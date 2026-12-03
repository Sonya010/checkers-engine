import { Position } from '../rules/types.js';
import { DRAW_SCORE, evaluatePosition, WIN_SCORE } from './evaluation.js';
import { orderMoves } from './move-ordering.js';
import { EvaluationWeights, SearchStats } from './types.js';

const QUIESCENCE_INFINITY = 1000000;

export function quiescenceSearch(
  position: Position,
  ply: number,
  alpha: number,
  beta: number,
  remainingDepth: number,
  weights: EvaluationWeights,
  stats: SearchStats,
  shouldAbort?: () => boolean,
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

  const orderedCaptures = orderMoves(legalMoves, position);
  let bestScore = -QUIESCENCE_INFINITY;
  let currentAlpha = alpha;

  for (let i = 0; i < orderedCaptures.length; i++) {
    if (shouldAbort && shouldAbort()) {
      return bestScore === -QUIESCENCE_INFINITY
        ? evaluatePosition(position, position.turn, weights)
        : bestScore;
    }

    const nextPos = position.apply(orderedCaptures[i]);
    const score = -quiescenceSearch(
      nextPos,
      ply + 1,
      -beta,
      -currentAlpha,
      remainingDepth - 1,
      weights,
      stats,
      shouldAbort,
    );

    if (score > bestScore) {
      bestScore = score;
    }
    if (score > currentAlpha) {
      currentAlpha = score;
    }
    if (currentAlpha >= beta) {
      stats.cutoffs++;
      break;
    }
  }

  return bestScore;
}
