import { Position } from '../../src/rules/types.js';
import { INFINITY_SCORE } from '../../src/search/config.js';
import {
  createEvaluationWeights,
  DRAW_SCORE,
  evaluatePosition,
  WIN_SCORE,
} from '../../src/search/evaluation.js';
import {
  DEFAULT_QUIESCENCE_MAX_DEPTH,
  EvaluationWeights,
  SearchCounters,
  SearchResult,
} from '../../src/search/types.js';

export function plainMinimaxSearch(
  position: Position,
  depth: number,
  weights: EvaluationWeights = createEvaluationWeights(),
  useQuiescence: boolean = false,
  quiescenceMaxDepth: number = DEFAULT_QUIESCENCE_MAX_DEPTH,
): SearchResult {
  const legalMoves = position.legalMoves();
  if (legalMoves.length === 0) {
    throw new Error('No legal moves in position');
  }

  const startTime = Date.now();
  const stats: SearchCounters = {
    nodesVisited: 0,
    quiescenceNodes: 0,
    cutoffs: 0,
    ttHits: 0,
    ttStores: 0,
    elapsedMs: 0,
  };

  let bestMove = legalMoves[0];
  let bestScore = -INFINITY_SCORE;

  for (let i = 0; i < legalMoves.length; i++) {
    const move = legalMoves[i];
    const nextPos = position.apply(move);
    const score = -plainNegamax(
      nextPos,
      depth - 1,
      1,
      weights,
      useQuiescence,
      quiescenceMaxDepth,
      stats,
    );
    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  stats.elapsedMs = Date.now() - startTime;
  return Object.freeze({
    bestMove,
    score: bestScore,
    depth,
    stats: Object.freeze(stats),
  });
}

function plainQuiescence(
  position: Position,
  ply: number,
  remainingDepth: number,
  weights: EvaluationWeights,
  stats: SearchCounters,
): number {
  stats.nodesVisited++;
  stats.quiescenceNodes++;

  const status = position.status();
  if (status.kind === 'win') {
    return status.winner === position.turn
      ? WIN_SCORE - ply
      : -(WIN_SCORE - ply);
  }
  if (status.kind === 'draw') {
    return DRAW_SCORE;
  }

  const legalMoves = position.legalMoves();
  const isCapturePosition =
    legalMoves.length > 0 && legalMoves[0].captured.length > 0;

  if (!isCapturePosition || remainingDepth <= 0) {
    return evaluatePosition(position, position.turn, weights);
  }

  let bestScore = -INFINITY_SCORE;
  for (let i = 0; i < legalMoves.length; i++) {
    const nextPos = position.apply(legalMoves[i]);
    const score = -plainQuiescence(
      nextPos,
      ply + 1,
      remainingDepth - 1,
      weights,
      stats,
    );
    if (score > bestScore) {
      bestScore = score;
    }
  }

  return bestScore;
}

function plainNegamax(
  position: Position,
  depth: number,
  ply: number,
  weights: EvaluationWeights,
  useQuiescence: boolean,
  quiescenceMaxDepth: number,
  stats: SearchCounters,
): number {
  const status = position.status();
  if (status.kind === 'win') {
    stats.nodesVisited++;
    return status.winner === position.turn
      ? WIN_SCORE - ply
      : -(WIN_SCORE - ply);
  }
  if (status.kind === 'draw') {
    stats.nodesVisited++;
    return DRAW_SCORE;
  }
  if (depth <= 0) {
    if (useQuiescence) {
      return plainQuiescence(position, ply, quiescenceMaxDepth, weights, stats);
    }
    stats.nodesVisited++;
    return evaluatePosition(position, position.turn, weights);
  }

  stats.nodesVisited++;
  const legalMoves = position.legalMoves();

  let bestScore = -INFINITY_SCORE;
  for (let i = 0; i < legalMoves.length; i++) {
    const nextPos = position.apply(legalMoves[i]);
    const score = -plainNegamax(
      nextPos,
      depth - 1,
      ply + 1,
      weights,
      useQuiescence,
      quiescenceMaxDepth,
      stats,
    );
    if (score > bestScore) {
      bestScore = score;
    }
  }

  return bestScore;
}
