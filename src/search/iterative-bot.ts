import { Move, Position } from '../rules/types.js';
import { createEvaluationWeights } from './evaluation.js';
import { SearchAbortControl, searchFixedDepth } from './minimax-bot.js';
import { TranspositionTable } from './transposition-table.js';
import {
  Bot,
  DEFAULT_QUIESCENCE_MAX_DEPTH,
  DEFAULT_TT_MAX_ENTRIES,
  EvaluationWeights,
  IterativeBotOptions,
  SearchResult,
  SearchStats,
} from './types.js';

const DEFAULT_ITERATIVE_MAX_DEPTH = 12;

export class IterativeBot implements Bot {
  readonly timeMs: number;
  readonly maxDepth: number;
  readonly useMoveOrdering: boolean;
  readonly useTranspositionTable: boolean;
  readonly useQuiescence: boolean;
  readonly quiescenceMaxDepth: number;
  readonly weights: EvaluationWeights;
  private readonly tt: TranspositionTable | null;
  private readonly clock: () => number;

  constructor(options: IterativeBotOptions) {
    this.timeMs = Math.max(1, options.timeMs);
    this.maxDepth = Math.max(1, options.maxDepth ?? DEFAULT_ITERATIVE_MAX_DEPTH);
    this.useMoveOrdering = options.useMoveOrdering ?? true;
    this.useTranspositionTable = options.useTranspositionTable ?? true;
    this.useQuiescence = options.useQuiescence ?? false;
    this.quiescenceMaxDepth =
      options.quiescenceMaxDepth ?? DEFAULT_QUIESCENCE_MAX_DEPTH;
    this.weights = createEvaluationWeights(options.weights);
    this.tt = this.useTranspositionTable
      ? new TranspositionTable(options.ttMaxEntries ?? DEFAULT_TT_MAX_ENTRIES)
      : null;
    this.clock = options.clock ?? (() => Date.now());
  }

  chooseMove(position: Position): Move {
    return this.search(position).bestMove;
  }

  search(position: Position): SearchResult {
    const legalMoves = position.legalMoves();
    if (legalMoves.length === 0) {
      throw new Error(
        'IterativeBot cannot choose a move: no legal moves available',
      );
    }

    const startTime = this.clock();
    const deadline = startTime + this.timeMs;
    const totalStats: SearchStats = {
      nodesVisited: 0,
      quiescenceNodes: 0,
      cutoffs: 0,
      ttHits: 0,
      ttStores: 0,
      elapsedMs: 0,
    };

    const config = {
      useMoveOrdering: this.useMoveOrdering,
      useQuiescence: this.useQuiescence,
      quiescenceMaxDepth: this.quiescenceMaxDepth,
      weights: this.weights,
    };

    let bestMove: Move = legalMoves[0];
    let bestScore = 0;
    let completedDepth = 0;

    for (let depth = 1; depth <= this.maxDepth; depth++) {
      if (depth > 1 && this.clock() >= deadline) {
        break;
      }

      const control: SearchAbortControl = {
        aborted: false,
        checkAbort: depth > 1 ? () => this.clock() >= deadline : undefined,
      };

      const outcome = searchFixedDepth(
        position,
        depth,
        config,
        this.tt,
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

    totalStats.elapsedMs = Math.max(0, this.clock() - startTime);
    return {
      bestMove,
      score: bestScore,
      depth: completedDepth,
      stats: totalStats,
    };
  }
}
