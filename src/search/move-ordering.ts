import { getSquareCoords } from '../rules/board.js';
import { movesEqual } from '../rules/move-generator.js';
import { Move, Position } from '../rules/types.js';

export function scoreMoveForOrdering(
  move: Move,
  position: Position,
  ttBestMove?: Move | null,
): number {
  if (ttBestMove && movesEqual(move, ttBestMove)) {
    return 100000;
  }

  let priority = 0;
  if (move.captured.length > 0) {
    priority += 10000 + move.captured.length * 1000;
  }
  if (move.promotes) {
    priority += 5000;
  }

  const boardSize = position.rules.boardSize;
  const endSq = move.path[move.path.length - 1];
  const { row, col } = getSquareCoords(endSq, boardSize);
  const centerCoord = (boardSize - 1) / 2;
  const distFromCenter =
    Math.abs(row - centerCoord) + Math.abs(col - centerCoord);
  const centerBonus = Math.round((boardSize - distFromCenter) * 5);

  const advancement =
    position.turn === 'white' ? boardSize - 1 - row : row;
  priority += advancement * 10 + centerBonus;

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
