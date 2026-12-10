import { Move, Position } from '../rules/types.js';
import {
  assertPositiveInteger,
  bindBotRules,
  computeSearchClockCap,
  evaluateTerminalStatus,
  INFINITY_SCORE,
  resolveSearchConfig,
} from './config.js';
import { NoLegalMoveError } from './errors.js';
import { evaluatePosition, WIN_SCORE } from './evaluation.js';
import { orderMoves } from './move-ordering.js';
import { quiescenceSearch } from './quiescence.js';
import { BoundFlag, TranspositionTable } from './transposition-table.js';
import {
  Bot,
  DEFAULT_SEARCH_DEPTH,
  EvaluationWeights,
  MinimaxBotOptions,
  SearchCounters,
  SearchResult,
} from './types.js';

const MATE_THRESHOLD = WIN_SCORE - 1000;

export interface FixedDepthSearchConfig {
  readonly useMoveOrdering: boolean;
  readonly useQuiescence: boolean;
  readonly quiescenceMaxDepth: number;
  readonly weights: EvaluationWeights;
  readonly clockCap?: number;
}

export interface SearchAbortControl {
  aborted: boolean;
  readonly checkAbort?: () => boolean;
}

interface SearchContext {
  readonly config: FixedDepthSearchConfig;
  readonly clockCap: number;
  readonly tt: TranspositionTable | null;
  readonly stats: SearchCounters;
  readonly control: SearchAbortControl;
  readonly checkQuiescenceAbort?: () => boolean;
}

function toStoredScore(score: number, ply: number): number {
  if (score > MATE_THRESHOLD) {
    return score + ply;
  }
  if (score < -MATE_THRESHOLD) {
    return score - ply;
  }
  return score;
}

function fromStoredScore(score: number, ply: number): number {
  if (score > MATE_THRESHOLD) {
    return score - ply;
  }
  if (score < -MATE_THRESHOLD) {
    return score + ply;
  }
  return score;
}

export function searchFixedDepth(
  position: Position,
  targetDepth: number,
  config: FixedDepthSearchConfig,
  tt: TranspositionTable | null,
  stats: SearchCounters,
  control: SearchAbortControl,
  preferredRootMove?: Move | null,
): { readonly bestMove: Move; readonly score: number } | null {
  assertPositiveInteger(targetDepth, 'depth');

  const legalMoves = position.legalMoves();
  if (legalMoves.length === 0) {
    throw new NoLegalMoveError(
      'Cannot search position: no legal moves available',
    );
  }

  const clockCap =
    config.clockCap ??
    computeSearchClockCap(
      targetDepth,
      config.useQuiescence,
      config.quiescenceMaxDepth,
    );

  const checkAbort = control.checkAbort;
  const ctx: SearchContext = {
    config,
    clockCap,
    tt,
    stats,
    control,
    checkQuiescenceAbort: checkAbort
      ? () => {
          if (checkAbort()) {
            control.aborted = true;
            return true;
          }
          return false;
        }
      : undefined,
  };

  const rootKey = position.searchKeyWithCap(clockCap);
  let ttRootMove: Move | null = preferredRootMove ?? null;
  if (tt) {
    const ttEntry = tt.lookup(rootKey);
    if (ttEntry !== undefined) {
      stats.ttHits++;
      if (ttRootMove === null) {
        ttRootMove = ttEntry.bestMove;
      }
    }
  }

  const orderedRootMoves = config.useMoveOrdering
    ? orderMoves(legalMoves, position, ttRootMove)
    : [...legalMoves];

  let bestMove: Move = orderedRootMoves[0];
  let bestScore = -INFINITY_SCORE;
  let alpha = -INFINITY_SCORE;
  const beta = INFINITY_SCORE;

  for (let i = 0; i < orderedRootMoves.length; i++) {
    if (control.checkAbort && control.checkAbort()) {
      control.aborted = true;
      return null;
    }

    const move = orderedRootMoves[i];
    const nextPos = position.apply(move);
    const score = -negamaxAlphaBeta(
      nextPos,
      targetDepth - 1,
      1,
      -beta,
      -alpha,
      ctx,
    );

    if (control.aborted) {
      return null;
    }

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
    if (score > alpha) {
      alpha = score;
    }
  }

  if (tt) {
    tt.store({
      key: rootKey,
      depth: targetDepth,
      score: toStoredScore(bestScore, 0),
      flag: 'exact',
      bestMove,
    });
    stats.ttStores++;
  }

  return { bestMove, score: bestScore };
}

function negamaxAlphaBeta(
  position: Position,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  ctx: SearchContext,
): number {
  if (ctx.control.checkAbort && ctx.control.checkAbort()) {
    ctx.control.aborted = true;
    return 0;
  }

  const status = position.status();
  if (status.kind !== 'ongoing') {
    ctx.stats.nodesVisited++;
    return evaluateTerminalStatus(status, position.turn, ply);
  }

  if (depth <= 0) {
    if (ctx.config.useQuiescence) {
      return quiescenceSearch(
        position,
        ply,
        alpha,
        beta,
        ctx.config.quiescenceMaxDepth,
        ctx.config.weights,
        ctx.stats,
        ctx.checkQuiescenceAbort,
      );
    }
    ctx.stats.nodesVisited++;
    return evaluatePosition(position, position.turn, ctx.config.weights);
  }

  ctx.stats.nodesVisited++;

  const alphaOrig = alpha;
  let currentAlpha = alpha;
  let currentBeta = beta;
  let ttBestMove: Move | null = null;
  const posKey = ctx.tt ? position.searchKeyWithCap(ctx.clockCap) : 0n;

  if (ctx.tt) {
    const ttEntry = ctx.tt.lookup(posKey);
    if (ttEntry !== undefined) {
      ctx.stats.ttHits++;
      ttBestMove = ttEntry.bestMove;
      if (ttEntry.depth === depth) {
        const entryScore = fromStoredScore(ttEntry.score, ply);
        if (ttEntry.flag === 'exact') {
          return entryScore;
        }
        if (ttEntry.flag === 'lowerbound' && entryScore > currentAlpha) {
          currentAlpha = entryScore;
        } else if (ttEntry.flag === 'upperbound' && entryScore < currentBeta) {
          currentBeta = entryScore;
        }
        if (currentAlpha >= currentBeta) {
          ctx.stats.cutoffs++;
          return entryScore;
        }
      }
    }
  }

  const legalMoves = position.legalMoves();
  const moves = ctx.config.useMoveOrdering
    ? orderMoves(legalMoves, position, ttBestMove)
    : legalMoves;

  let bestScore = -INFINITY_SCORE;
  let bestMove: Move = moves[0];

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    const nextPos = position.apply(move);
    const score = -negamaxAlphaBeta(
      nextPos,
      depth - 1,
      ply + 1,
      -currentBeta,
      -currentAlpha,
      ctx,
    );

    if (ctx.control.aborted) {
      return 0;
    }

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
    if (score > currentAlpha) {
      currentAlpha = score;
    }
    if (currentAlpha >= currentBeta) {
      ctx.stats.cutoffs++;
      break;
    }
  }

  if (ctx.tt) {
    let flag: BoundFlag = 'exact';
    if (bestScore <= alphaOrig) {
      flag = 'upperbound';
    } else if (bestScore >= currentBeta) {
      flag = 'lowerbound';
    }
    ctx.tt.store({
      key: posKey,
      depth,
      score: toStoredScore(bestScore, ply),
      flag,
      bestMove,
    });
    ctx.stats.ttStores++;
  }

  return bestScore;
}

export class MinimaxBot implements Bot {
  readonly depth: number;
  readonly useMoveOrdering: boolean;
  readonly useTranspositionTable: boolean;
  readonly useQuiescence: boolean;
  readonly quiescenceMaxDepth: number;
  readonly weights: EvaluationWeights;
  readonly #tt: TranspositionTable | null;
  #boundRules: string | null = null;
  #activeClockCap: number;

  constructor(optionsOrDepth: number | MinimaxBotOptions = DEFAULT_SEARCH_DEPTH) {
    const rawOptions: MinimaxBotOptions =
      typeof optionsOrDepth === 'number'
        ? { depth: optionsOrDepth }
        : optionsOrDepth;

    this.depth = assertPositiveInteger(rawOptions.depth, 'depth');
    const resolved = resolveSearchConfig(rawOptions);
    this.useMoveOrdering = resolved.useMoveOrdering;
    this.useTranspositionTable = resolved.useTranspositionTable;
    this.useQuiescence = resolved.useQuiescence;
    this.quiescenceMaxDepth = resolved.quiescenceMaxDepth;
    this.weights = resolved.weights;
    this.#activeClockCap = computeSearchClockCap(
      this.depth,
      this.useQuiescence,
      this.quiescenceMaxDepth,
    );
    this.#tt = this.useTranspositionTable
      ? new TranspositionTable(resolved.ttMaxEntries)
      : null;
  }

  chooseMove(position: Position): Move {
    return this.search(position).bestMove;
  }

  search(position: Position, customDepth?: number): SearchResult {
    const targetDepth =
      customDepth === undefined
        ? this.depth
        : assertPositiveInteger(customDepth, 'depth');

    this.#boundRules = bindBotRules(this.#boundRules, position);

    const startTime = Date.now();
    const stats: SearchCounters = {
      nodesVisited: 0,
      quiescenceNodes: 0,
      cutoffs: 0,
      ttHits: 0,
      ttStores: 0,
      elapsedMs: 0,
    };
    const control: SearchAbortControl = { aborted: false };
    const neededCap = computeSearchClockCap(
      targetDepth,
      this.useQuiescence,
      this.quiescenceMaxDepth,
    );
    if (neededCap > this.#activeClockCap) {
      this.#tt?.clear();
      this.#activeClockCap = neededCap;
    }
    const clockCap = this.#activeClockCap;

    const outcome = searchFixedDepth(
      position,
      targetDepth,
      {
        useMoveOrdering: this.useMoveOrdering,
        useQuiescence: this.useQuiescence,
        quiescenceMaxDepth: this.quiescenceMaxDepth,
        weights: this.weights,
        clockCap,
      },
      this.#tt,
      stats,
      control,
    );

    if (outcome === null) {
      throw new Error('Fixed-depth search aborted unexpectedly');
    }

    stats.elapsedMs = Date.now() - startTime;
    return Object.freeze({
      bestMove: outcome.bestMove,
      score: outcome.score,
      depth: targetDepth,
      stats: Object.freeze(stats),
    });
  }
}
