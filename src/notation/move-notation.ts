import { Move, Position, Rules, Square } from '../rules/types.js';
import {
  formatSquare,
  getCoordinateFormat,
  parseSquare,
} from './coordinates.js';
import { ParseError } from './errors.js';

export function getCaptureSeparator(rules: Rules): ':' | 'x' {
  return getCoordinateFormat(rules) === 'algebraic' ? ':' : 'x';
}

export function formatMove(move: Move, rules: Rules): string {
  if (move.path.length === 0) {
    throw new RangeError('Move path must contain at least one destination square');
  }
  const allSquares = [move.from, ...move.path];
  const formattedSquares = allSquares.map((sq) => formatSquare(sq, rules));
  const separator =
    move.captured.length > 0 ? getCaptureSeparator(rules) : '-';
  return formattedSquares.join(separator);
}

interface ParsedMoveSegments {
  readonly isCapture: boolean;
  readonly parts: readonly string[];
}

function splitAndValidateMoveText(
  trimmed: string,
  originalText: string,
  rules: Rules,
  line?: number,
  column?: number,
): ParsedMoveSegments {
  if (trimmed.length === 0) {
    throw new ParseError('Empty move string', line, column, originalText);
  }

  if (/\s/.test(trimmed)) {
    throw new ParseError(
      `Move '${trimmed}' cannot contain internal whitespace`,
      line,
      column,
      originalText,
    );
  }

  const expectedCapSep = getCaptureSeparator(rules);
  if (/[X×]/.test(trimmed)) {
    throw new ParseError(
      `Capture move '${trimmed}' must use '${expectedCapSep}' separator for ${rules.id} rules`,
      line,
      column,
      originalText,
    );
  }

  const hasDash = trimmed.includes('-');
  const hasColon = trimmed.includes(':');
  const hasX = trimmed.includes('x');
  const separatorTypesCount =
    (hasDash ? 1 : 0) + (hasColon ? 1 : 0) + (hasX ? 1 : 0);

  if (separatorTypesCount === 0) {
    throw new ParseError(
      `Missing move separator ('-' or '${expectedCapSep}') in '${trimmed}'`,
      line,
      column,
      originalText,
    );
  }

  if (separatorTypesCount > 1) {
    throw new ParseError(
      `Mixed move separators in '${trimmed}'`,
      line,
      column,
      originalText,
    );
  }

  const isCapture = hasColon || hasX;
  if (isCapture) {
    if (expectedCapSep === ':' && !hasColon) {
      throw new ParseError(
        `Capture move '${trimmed}' must use ':' separator for ${rules.id} rules`,
        line,
        column,
        originalText,
      );
    }
    if (expectedCapSep === 'x' && !hasX) {
      throw new ParseError(
        `Capture move '${trimmed}' must use 'x' separator for ${rules.id} rules`,
        line,
        column,
        originalText,
      );
    }
  }

  const separator = isCapture ? expectedCapSep : '-';
  const parts = trimmed.split(separator);

  for (let i = 0; i < parts.length; i++) {
    if (parts[i].length === 0) {
      throw new ParseError(
        `Malformed move '${trimmed}' with empty square segment`,
        line,
        column,
        originalText,
      );
    }
  }

  if (!isCapture && parts.length !== 2) {
    throw new ParseError(
      `Quiet move '${trimmed}' must have exactly 2 squares`,
      line,
      column,
      originalText,
    );
  }

  if (getCoordinateFormat(rules) === 'algebraic') {
    for (let i = 0; i < parts.length; i++) {
      if (/[A-Z]/.test(parts[i])) {
        throw new ParseError(
          `Invalid algebraic square coordinate '${parts[i]}'`,
          line,
          column,
          originalText,
        );
      }
    }
  }

  return { isCapture, parts };
}

function matchQuietMove(
  fromSq: Square,
  targetSq: Square,
  legalMoves: readonly Move[],
  trimmed: string,
  originalText: string,
  line?: number,
  column?: number,
): Move {
  for (let i = 0; i < legalMoves.length; i++) {
    const m = legalMoves[i];
    if (
      m.captured.length === 0 &&
      m.from === fromSq &&
      m.path.length === 1 &&
      m.path[0] === targetSq
    ) {
      return m;
    }
  }

  throw new ParseError(
    `Quiet move '${trimmed}' is not legal in the current position`,
    line,
    column,
    originalText,
  );
}

function matchCaptureMove(
  fromSq: Square,
  pathSquares: readonly Square[],
  legalMoves: readonly Move[],
  trimmed: string,
  originalText: string,
  line?: number,
  column?: number,
): Move {
  const exactMatches: Move[] = [];
  for (let i = 0; i < legalMoves.length; i++) {
    const m = legalMoves[i];
    if (
      m.captured.length > 0 &&
      m.from === fromSq &&
      arraysMatch(m.path, pathSquares)
    ) {
      exactMatches.push(m);
    }
  }

  if (exactMatches.length === 1) {
    return exactMatches[0];
  }
  if (exactMatches.length > 1) {
    throw new ParseError(
      `Ambiguous capture move '${trimmed}' matches multiple legal paths`,
      line,
      column,
      originalText,
    );
  }

  if (pathSquares.length === 1) {
    const endSq = pathSquares[0];
    const endpointMatches = legalMoves.filter(
      (m) =>
        m.captured.length > 0 &&
        m.from === fromSq &&
        m.path[m.path.length - 1] === endSq,
    );

    if (endpointMatches.length === 1) {
      return endpointMatches[0];
    }
    if (endpointMatches.length > 1) {
      throw new ParseError(
        `Shorthand capture '${trimmed}' is ambiguous (${endpointMatches.length} possible paths)`,
        line,
        column,
        originalText,
      );
    }
  }

  throw new ParseError(
    `Capture move '${trimmed}' is not legal in the current position`,
    line,
    column,
    originalText,
  );
}

export function parseMove(
  text: string,
  position: Position,
  line?: number,
  column?: number,
): Move {
  const trimmed = text.trim();
  const { isCapture, parts } = splitAndValidateMoveText(
    trimmed,
    text,
    position.rules,
    line,
    column,
  );

  const squares: Square[] = parts.map((part) =>
    parseSquare(part, position.rules, line, column),
  );

  const fromSq = squares[0];
  const pathSquares = squares.slice(1);
  const legalMoves = position.legalMoves();

  if (!isCapture) {
    return matchQuietMove(
      fromSq,
      pathSquares[0],
      legalMoves,
      trimmed,
      text,
      line,
      column,
    );
  }

  return matchCaptureMove(
    fromSq,
    pathSquares,
    legalMoves,
    trimmed,
    text,
    line,
    column,
  );
}

function arraysMatch(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}
