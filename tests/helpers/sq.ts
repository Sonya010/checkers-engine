import {
  parseSquareAlgebraic,
  parseSquareNumeric,
} from '../../src/notation/coordinates.js';
import { Move, Position, Square } from '../../src/rules/types.js';

export function sq(coord: string): Square {
  return parseSquareAlgebraic(coord, 8);
}

export function sqEn(num: number): Square {
  return parseSquareNumeric(String(num), 8);
}

export function sqInt(num: number): Square {
  return parseSquareNumeric(String(num), 10);
}

export function findLegalMove(
  position: Position,
  from: Square,
  to: Square,
): Move {
  const found = position
    .legalMoves()
    .find((m) => m.from === from && m.path[m.path.length - 1] === to);
  if (!found) {
    throw new Error(`No legal move from square ${from} to square ${to}`);
  }
  return found;
}
