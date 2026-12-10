import { Game } from '../../rules/game.js';
import { GameStatus } from '../../rules/types.js';
import { ParseError } from '../errors.js';
import { formatMove } from '../move-notation.js';
import { PdnGame, PdnMoveEntry, PdnResult } from '../types.js';
import { MOVE_SYNTAX_REGEX, parsePdn } from './parser.js';
import { isPdnResult } from './tokenizer.js';

const STANDARD_HEADER_ORDER: readonly string[] = Object.freeze([
  'Event',
  'Site',
  'Date',
  'Round',
  'White',
  'Black',
  'Result',
  'GameType',
  'Rules',
]);

const HEADER_NAME_REGEX = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_PDN_LINE_LENGTH = 80;

export function statusToPdnResult(status: GameStatus): PdnResult {
  if (status.kind === 'win') {
    return status.winner === 'white' ? '1-0' : '0-1';
  }
  if (status.kind === 'draw') {
    return '1/2-1/2';
  }
  return '*';
}

export function formatPdn(game: PdnGame): string {
  const lines: string[] = [];
  const headerKeys = Object.keys(game.headers);

  const orderedKeys: string[] = [];
  for (const stdKey of STANDARD_HEADER_ORDER) {
    if (headerKeys.includes(stdKey)) {
      orderedKeys.push(stdKey);
    }
  }
  for (const key of headerKeys) {
    if (!orderedKeys.includes(key)) {
      orderedKeys.push(key);
    }
  }

  for (const key of orderedKeys) {
    if (!HEADER_NAME_REGEX.test(key)) {
      throw new ParseError(`Invalid PDN header name '${key}'`);
    }
    const rawVal = game.headers[key];
    if (/[\r\n]/.test(rawVal)) {
      throw new ParseError(
        `PDN header value for '${key}' cannot contain line breaks`,
      );
    }
    const escaped = rawVal.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    lines.push(`[${key} "${escaped}"]`);
  }

  if (lines.length > 0) {
    lines.push('');
  }

  if (!isPdnResult(game.result)) {
    throw new ParseError(`Invalid PDN result token '${String(game.result)}'`);
  }

  const moveTokens: string[] = [];

  for (let i = 0; i < game.moves.length; i++) {
    const entry = game.moves[i];
    if (
      entry.moveNumber !== undefined &&
      (!Number.isInteger(entry.moveNumber) || entry.moveNumber < 1)
    ) {
      throw new ParseError(
        `Invalid PDN move number '${String(entry.moveNumber)}'`,
      );
    }
    if (
      entry.text.length === 0 ||
      /\s/.test(entry.text) ||
      isPdnResult(entry.text) ||
      !MOVE_SYNTAX_REGEX.test(entry.text)
    ) {
      throw new ParseError(`Invalid PDN move text '${entry.text}'`);
    }
    if (i % 2 === 0) {
      const moveNum = entry.moveNumber ?? Math.floor(i / 2) + 1;
      moveTokens.push(`${moveNum}.`);
    }
    moveTokens.push(entry.text);
    if (entry.comment !== undefined && entry.comment.trim().length > 0) {
      const comment = entry.comment.trim();
      if (comment.includes('{') || comment.includes('}')) {
        throw new ParseError(
          `PDN comment cannot contain brace characters ('{' or '}')`,
        );
      }
      moveTokens.push(`{${comment}}`);
    }
  }

  moveTokens.push(game.result);

  const wrappedMoves = wrapTokensToLines(moveTokens, MAX_PDN_LINE_LENGTH);
  for (const moveLine of wrappedMoves) {
    lines.push(moveLine);
  }

  const output = lines.join('\n').trim() + '\n';
  const reparsed = parsePdn(output);
  if (
    reparsed.result !== game.result ||
    reparsed.moves.length !== game.moves.length
  ) {
    throw new ParseError('Formatted PDN failed round-trip verification');
  }
  for (let i = 0; i < game.moves.length; i++) {
    if (reparsed.moves[i].text !== game.moves[i].text) {
      throw new ParseError(
        `Formatted PDN move '${game.moves[i].text}' failed round-trip verification`,
      );
    }
  }

  return output;
}

function wrapTokensToLines(
  tokens: readonly string[],
  maxLen: number,
): string[] {
  const lines: string[] = [];
  let currentLine = '';

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (currentLine.length === 0) {
      currentLine = tok;
    } else if (currentLine.length + 1 + tok.length <= maxLen) {
      currentLine += ` ${tok}`;
    } else {
      lines.push(currentLine);
      currentLine = tok;
    }
  }

  if (currentLine.length > 0) {
    lines.push(currentLine);
  }

  return lines;
}

export function gameToPdn(
  game: Game,
  extraHeaders: Record<string, string> = {},
  overrideStatus?: GameStatus,
): PdnGame {
  const status = overrideStatus ?? game.status();
  const result = statusToPdnResult(status);
  const rules = game.rules;

  const headers: Record<string, string> = {
    Event: extraHeaders.Event ?? 'Checkers Game',
    White: extraHeaders.White ?? 'White',
    Black: extraHeaders.Black ?? 'Black',
    Rules: extraHeaders.Rules ?? rules.id,
    Result: extraHeaders.Result ?? result,
    ...extraHeaders,
  };

  const moves: PdnMoveEntry[] = [];

  for (let i = 0; i < game.entries.length; i++) {
    const entry = game.entries[i];
    const formatted = formatMove(entry.move, rules);
    moves.push(
      Object.freeze({
        moveNumber: i % 2 === 0 ? Math.floor(i / 2) + 1 : undefined,
        text: formatted,
      }),
    );
  }

  return Object.freeze({
    headers: Object.freeze(headers),
    moves: Object.freeze(moves),
    result,
  });
}

export function formatGameAsPdn(
  game: Game,
  extraHeaders: Record<string, string> = {},
  overrideStatus?: GameStatus,
): string {
  return formatPdn(gameToPdn(game, extraHeaders, overrideStatus));
}
