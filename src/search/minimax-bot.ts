import { GameStatus, Move, Position } from '../rules/types.js';
import {
  createEvaluationWeights,
  DRAW_SCORE,
  evaluatePosition,
  WIN_SCORE,
} from './evaluation.js';
import { orderMoves } from './move-ordering.js';
import { quiescenceSearch } from './quiescence.js';
import { BoundFlag, TranspositionTable } from './transposition-table.js';
import {
  Bot,
  DEFAULT_QUIESCENCE_MAX_DEPTH,
  DEFAULT_SEARCH_DEPTH,
  DEFAULT_TT_MAX_ENTRIES,
  EvaluationWeights,
  MinimaxBotOptions,
  SearchResult,
  SearchStats,
} from './types.js';

const INFINITY_SCORE = 1000000;
const MATE_THRESHOLD = WIN_SCORE - 1000;

export interface FixedDepthSearchConfig {
  readonly useMoveOrdering: boolean;
  readonly useQuiescence: boolean;
  readonly quiescenceMaxDepth: number;
  readonly weights: EvaluationWeights;
}

export interface SearchAbortControl {
  aborted: boolean;
  readonly checkAbort?: () => boolean;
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

function evaluateTerminalStatus(
  status: GameStatus,
  turn: Position['turn'],
  ply: number,
): number {
  if (status.kind === 'win') {
    return status.winner === turn ? WIN_SCORE - ply : -(WIN_SCORE - ply);
  }
  return DRAW_SCORE;
}

export function searchFixedDepth(
  position: Position,
  targetDepth: number,
  config: FixedDepthSearchConfig,
  tt: TranspositionTable | null,
  stats: SearchStats,
  control: SearchAbortControl,
  preferredRootMove?: Move | null,
): { readonly bestMove: Move; readonly score: number } | null {
  const legalMoves = position.legalMoves();
  if (legalMoves.length === 0) {
    throw new Error('Cannot search position: no legal moves available');
  }

  let ttRootMove: Move | null = preferredRootMove ?? null;
  if (tt) {
    const ttEntry = tt.lookup(position.searchKey);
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
      config,
      tt,
      stats,
      control,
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
      key: position.searchKey,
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
  config: FixedDepthSearchConfig,
  tt: TranspositionTable | null,
  stats: SearchStats,
  control: SearchAbortControl,
): number {
  if (control.checkAbort && control.checkAbort()) {
    control.aborted = true;
    return 0;
  }

  const status = position.status();
  if (status.kind !== 'ongoing') {
    stats.nodesVisited++;
    return evaluateTerminalStatus(status, position.turn, ply);
  }

  if (depth <= 0) {
    if (config.useQuiescence) {
      const checkAbort = control.checkAbort;
      return quiescenceSearch(
        position,
        ply,
        alpha,
        beta,
        config.quiescenceMaxDepth,
        config.weights,
        stats,
        checkAbort
          ? () => {
              if (checkAbort()) {
                control.aborted = true;
                return true;
              }
              return false;
            }
          : undefined,
      );
    }
    stats.nodesVisited++;
    return evaluatePosition(position, position.turn, config.weights);
  }

  stats.nodesVisited++;

  const alphaOrig = alpha;
  let currentAlpha = alpha;
  let currentBeta = beta;
  let ttBestMove: Move | null = null;

  if (tt) {
    const ttEntry = tt.lookup(position.searchKey);
    if (ttEntry !== undefined) {
      stats.ttHits++;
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
          stats.cutoffs++;
          return entryScore;
        }
      }
    }
  }

  const legalMoves = position.legalMoves();
  const moves = config.useMoveOrdering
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
      config,
      tt,
      stats,
      control,
    );

    if (control.aborted) {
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
      stats.cutoffs++;
      break;
    }
  }

  if (tt) {
    let flag: BoundFlag = 'exact';
    if (bestScore <= alphaOrig) {
      flag = 'upperbound';
    } else if (bestScore >= currentBeta) {
      flag = 'lowerbound';
    }
    tt.store({
      key: position.searchKey,
      depth,
      score: toStoredScore(bestScore, ply),
      flag,
      bestMove,
    });
    stats.ttStores++;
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
  private readonly tt: TranspositionTable | null;

  constructor(optionsOrDepth: number | MinimaxBotOptions = DEFAULT_SEARCH_DEPTH) {
    if (typeof optionsOrDepth === 'number') {
      this.depth = Math.max(1, optionsOrDepth);
      this.useMoveOrdering = true;
      this.useTranspositionTable = true;
      this.useQuiescence = false;
      this.quiescenceMaxDepth = DEFAULT_QUIESCENCE_MAX_DEPTH;
      this.weights = createEvaluationWeights();
      this.tt = new TranspositionTable(DEFAULT_TT_MAX_ENTRIES);
    } else {
      this.depth = Math.max(1, optionsOrDepth.depth);
      this.useMoveOrdering = optionsOrDepth.useMoveOrdering ?? true;
      this.useTranspositionTable = optionsOrDepth.useTranspositionTable ?? true;
      this.useQuiescence = optionsOrDepth.useQuiescence ?? false;
      this.quiescenceMaxDepth =
        optionsOrDepth.quiescenceMaxDepth ?? DEFAULT_QUIESCENCE_MAX_DEPTH;
      this.weights = createEvaluationWeights(optionsOrDepth.weights);
      this.tt = this.useTranspositionTable
        ? new TranspositionTable(
            optionsOrDepth.ttMaxEntries ?? DEFAULT_TT_MAX_ENTRIES,
          )
        : null;
    }
  }

  chooseMove(position: Position): Move {
    return this.search(position).bestMove;
  }

  search(position: Position, customDepth?: number): SearchResult {
    const targetDepth = Math.max(1, customDepth ?? this.depth);
    const startTime = Date.now();
    const stats: SearchStats = {
      nodesVisited: 0,
      quiescenceNodes: 0,
      cutoffs: 0,
      ttHits: 0,
      ttStores: 0,
      elapsedMs: 0,
    };
    const control: SearchAbortControl = { aborted: false };

    const outcome = searchFixedDepth(
      position,
      targetDepth,
      {
        useMoveOrdering: this.useMoveOrdering,
        useQuiescence: this.useQuiescence,
        quiescenceMaxDepth: this.quiescenceMaxDepth,
        weights: this.weights,
      },
      this.tt,
      stats,
      control,
    );

    if (outcome === null) {
      throw new Error('Fixed-depth search aborted unexpectedly');
    }

    stats.elapsedMs = Date.now() - startTime;
    return {
      bestMove: outcome.bestMove,
      score: outcome.score,
      depth: targetDepth,
      stats,
    };
  }
}
