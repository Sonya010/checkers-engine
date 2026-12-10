import { Position } from '../rules/types.js';
import { evaluateTerminalStatus, INFINITY_SCORE } from './config.js';
import { evaluatePosition } from './evaluation.js';
import { orderMoves } from './move-ordering.js';
import { EvaluationWeights, SearchCounters } from './types.js';

export function quiescenceSearch(
  position: Position,
  ply: number,
  alpha: number,
  beta: number,
  remainingDepth: number,
  weights: EvaluationWeights,
  stats: SearchCounters,
  shouldAbort?: () => boolean,
): number {
  stats.nodesVisited++;
  stats.quiescenceNodes++;

  const status = position.status();
  if (status.kind !== 'ongoing') {
    return evaluateTerminalStatus(status, position.turn, ply);
  }

  const legalMoves = position.legalMoves();
  const isCapturePosition =
    legalMoves.length > 0 && legalMoves[0].captured.length > 0;

  if (!isCapturePosition || remainingDepth <= 0) {
    return evaluatePosition(position, position.turn, weights);
  }

  const orderedCaptures = orderMoves(legalMoves, position);
  let bestScore = -INFINITY_SCORE;
  let currentAlpha = alpha;

  for (let i = 0; i < orderedCaptures.length; i++) {
    if (shouldAbort && shouldAbort()) {
      return bestScore === -INFINITY_SCORE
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
