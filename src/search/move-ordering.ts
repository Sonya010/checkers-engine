import { getSquareCoords } from '../rules/board.js';
import { movesEqual } from '../rules/move-generator.js';
import { Move, Position } from '../rules/types.js';

const TT_BEST_MOVE_PRIORITY = 100000;
const CAPTURE_BASE_PRIORITY = 10000;
const CAPTURE_PER_PIECE_BONUS = 1000;
const PROMOTION_PRIORITY = 5000;
const ADVANCEMENT_WEIGHT = 10;
const CENTER_DISTANCE_WEIGHT = 5;

export function scoreMoveForOrdering(
  move: Move,
  position: Position,
  ttBestMove?: Move | null,
): number {
  if (ttBestMove && movesEqual(move, ttBestMove)) {
    return TT_BEST_MOVE_PRIORITY;
  }

  let priority = 0;
  if (move.captured.length > 0) {
    priority +=
      CAPTURE_BASE_PRIORITY + move.captured.length * CAPTURE_PER_PIECE_BONUS;
  }
  if (move.promotes) {
    priority += PROMOTION_PRIORITY;
  }

  const boardSize = position.rules.boardSize;
  const endSq = move.path[move.path.length - 1];
  const { row, col } = getSquareCoords(endSq, boardSize);
  const centerCoord = (boardSize - 1) / 2;
  const distFromCenter =
    Math.abs(row - centerCoord) + Math.abs(col - centerCoord);
  const centerBonus = Math.round(
    (boardSize - distFromCenter) * CENTER_DISTANCE_WEIGHT,
  );

  const advancement =
    position.turn === 'white' ? boardSize - 1 - row : row;
  priority += advancement * ADVANCEMENT_WEIGHT + centerBonus;

  return priority;
}

export function orderMoves(
  moves: readonly Move[],
  position: Position,
  ttBestMove?: Move | null,
): Move[] {
  const scored = moves.map((move) => ({
    move,
    priority: scoreMoveForOrdering(move, position, ttBestMove),
  }));

  scored.sort((a, b) => b.priority - a.priority);

  return scored.map((item) => item.move);
}
