import {
  getBoardSquares,
  getSquareCoords,
  squareFromCoords,
} from '../rules/board.js';
import { BoardSize, Rules, Square } from '../rules/types.js';
import { ParseError } from './errors.js';
import { CoordinateFormat } from './types.js';

export const FILE_LETTERS = 'abcdefghij';

export function getCoordinateFormat(rules: Rules): CoordinateFormat {
  return rules.id === 'ukrainian' ? 'algebraic' : 'numeric';
}

export function formatSquareAlgebraic(sq: Square, boardSize: BoardSize): string {
  const { row, col } = getSquareCoords(sq, boardSize);
  const file = FILE_LETTERS[col];
  const rank = boardSize - row;
  return `${file}${rank}`;
}

export function formatSquareNumeric(sq: Square, boardSize: BoardSize): string {
  const { row, col } = getSquareCoords(sq, boardSize);
  const squaresPerRow = boardSize / 2;
  const colIndexInRow = Math.floor(col / 2);
  const pdnNumber = row * squaresPerRow + colIndexInRow + 1;
  return String(pdnNumber);
}

export function formatSquare(sq: Square, rules: Rules): string {
  if (getCoordinateFormat(rules) === 'algebraic') {
    return formatSquareAlgebraic(sq, rules.boardSize);
  }
  return formatSquareNumeric(sq, rules.boardSize);
}

export function parseSquareAlgebraic(
  text: string,
  boardSize: BoardSize,
  line?: number,
  column?: number,
): Square {
  const trimmed = text.trim().toLowerCase();
  const match = /^([a-j])(10|[1-9])$/.exec(trimmed);
  if (!match) {
    throw new ParseError(
      `Invalid algebraic square coordinate '${text}'`,
      line,
      column,
      text,
    );
  }

  const fileChar = match[1];
  const rankNum = Number.parseInt(match[2], 10);
  const col = FILE_LETTERS.indexOf(fileChar);

  if (col < 0 || col >= boardSize || rankNum < 1 || rankNum > boardSize) {
    throw new ParseError(
      `Square '${text}' is outside ${boardSize}x${boardSize} board`,
      line,
      column,
      text,
    );
  }

  const row = boardSize - rankNum;
  const sq = squareFromCoords(row, col, boardSize);

  if (sq === null) {
    throw new ParseError(
      `Square '${text}' is a light square and not playable`,
      line,
      column,
      text,
    );
  }

  return sq;
}

export function parseSquareNumeric(
  text: string,
  boardSize: BoardSize,
  line?: number,
  column?: number,
): Square {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new ParseError(
      `Invalid numeric square coordinate '${text}'`,
      line,
      column,
      text,
    );
  }

  const num = Number.parseInt(trimmed, 10);
  const squareCount = getBoardSquares(boardSize).length;

  if (num < 1 || num > squareCount) {
    throw new ParseError(
      `Square number ${num} is out of range 1..${squareCount}`,
      line,
      column,
      text,
    );
  }

  const squaresPerRow = boardSize / 2;
  const zeroBased = num - 1;
  const row = Math.floor(zeroBased / squaresPerRow);
  const colInRow = zeroBased % squaresPerRow;
  const col = row % 2 === 0 ? colInRow * 2 + 1 : colInRow * 2;
  const sq = squareFromCoords(row, col, boardSize);

  if (sq === null) {
    throw new ParseError(
      `Square number ${num} did not map to a dark square`,
      line,
      column,
      text,
    );
  }

  return sq;
}

export function parseSquare(
  text: string,
  rules: Rules,
  line?: number,
  column?: number,
): Square {
  if (getCoordinateFormat(rules) === 'algebraic') {
    return parseSquareAlgebraic(text, rules.boardSize, line, column);
  }
  return parseSquareNumeric(text, rules.boardSize, line, column);
}
