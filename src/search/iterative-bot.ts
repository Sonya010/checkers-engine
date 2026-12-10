import { Move, Position } from '../rules/types.js';
import {
  assertPositiveFiniteNumber,
  assertPositiveInteger,
  bindBotRules,
  computeSearchClockCap,
  DEFAULT_ITERATIVE_MAX_DEPTH,
  resolveSearchConfig,
} from './config.js';
import { NoLegalMoveError } from './errors.js';
import { SearchAbortControl, searchFixedDepth } from './minimax-bot.js';
import { TranspositionTable } from './transposition-table.js';
import {
  Bot,
  EvaluationWeights,
  IterativeBotOptions,
  SearchCounters,
  SearchResult,
} from './types.js';

export class IterativeBot implements Bot {
  readonly timeMs: number;
  readonly maxDepth: number;
  readonly useMoveOrdering: boolean;
  readonly useTranspositionTable: boolean;
  readonly useQuiescence: boolean;
  readonly quiescenceMaxDepth: number;
  readonly weights: EvaluationWeights;
  readonly #tt: TranspositionTable | null;
  readonly #clock: () => number;
  #boundRules: string | null = null;

  constructor(options: IterativeBotOptions) {
    this.timeMs = assertPositiveFiniteNumber(options.timeMs, 'timeMs');
    this.maxDepth = assertPositiveInteger(
      options.maxDepth ?? DEFAULT_ITERATIVE_MAX_DEPTH,
      'maxDepth',
    );
    const resolved = resolveSearchConfig(options);
    this.useMoveOrdering = resolved.useMoveOrdering;
    this.useTranspositionTable = resolved.useTranspositionTable;
    this.useQuiescence = resolved.useQuiescence;
    this.quiescenceMaxDepth = resolved.quiescenceMaxDepth;
    this.weights = resolved.weights;
    this.#tt = this.useTranspositionTable
      ? new TranspositionTable(resolved.ttMaxEntries)
      : null;
    this.#clock = options.clock ?? (() => Date.now());
  }

  chooseMove(position: Position): Move {
    return this.search(position).bestMove;
  }

  search(position: Position): SearchResult {
    this.#boundRules = bindBotRules(this.#boundRules, position);

    const legalMoves = position.legalMoves();
    if (legalMoves.length === 0) {
      throw new NoLegalMoveError(
        'IterativeBot cannot choose a move: no legal moves available',
      );
    }

    const startTime = this.#clock();
    const deadline = startTime + this.timeMs;
    const totalStats: SearchCounters = {
      nodesVisited: 0,
      quiescenceNodes: 0,
      cutoffs: 0,
      ttHits: 0,
      ttStores: 0,
      elapsedMs: 0,
    };

    const clockCap = computeSearchClockCap(
      this.maxDepth,
      this.useQuiescence,
      this.quiescenceMaxDepth,
    );

    const config = {
      useMoveOrdering: this.useMoveOrdering,
      useQuiescence: this.useQuiescence,
      quiescenceMaxDepth: this.quiescenceMaxDepth,
      weights: this.weights,
      clockCap,
    };

    let bestMove: Move = legalMoves[0];
    let bestScore = 0;
    let completedDepth = 0;

    for (let depth = 1; depth <= this.maxDepth; depth++) {
      if (depth > 1 && this.#clock() >= deadline) {
        break;
      }

      const control: SearchAbortControl = {
        aborted: false,
        checkAbort: depth > 1 ? () => this.#clock() >= deadline : undefined,
      };

      const outcome = searchFixedDepth(
        position,
        depth,
        config,
        this.#tt,
        totalStats,
        control,
        completedDepth > 0 ? bestMove : null,
      );

      if (outcome === null || control.aborted) {
        break;
      }

      bestMove = outcome.bestMove;
      bestScore = outcome.score;
      completedDepth = depth;
    }

    totalStats.elapsedMs = Math.max(0, this.#clock() - startTime);
    return Object.freeze({
      bestMove,
      score: bestScore,
      depth: completedDepth,
      stats: Object.freeze(totalStats),
    });
  }
}
