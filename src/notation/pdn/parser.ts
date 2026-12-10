import { Game } from '../../rules/game.js';
import { Move, Rules } from '../../rules/types.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../rules/variants/index.js';
import { ParseError } from '../errors.js';
import { formatMove, parseMove } from '../move-notation.js';
import {
  PdnGame,
  PdnMoveEntry,
  PdnResult,
  ReplayedPdnGame,
  ReplayedPdnStep,
} from '../types.js';
import { isPdnResult, PdnToken, tokenizePdn } from './tokenizer.js';

export const MOVE_SYNTAX_REGEX =
  /^([a-j](?:10|[1-9])|\d+)(?:[-:x]([a-j](?:10|[1-9])|\d+))+$/;

export function parsePdn(text: string): PdnGame {
  const tokens = tokenizePdn(text);
  if (tokens.length === 0) {
    throw new ParseError('Empty PDN input', 1, 1, text);
  }

  let idx = 0;
  const headers: Record<string, string> = {};

  while (idx < tokens.length) {
    const tok = tokens[idx];
    if (tok.kind === 'COMMENT' && Object.keys(headers).length === 0) {
      idx++;
      continue;
    }

    if (tok.kind !== 'TAG_OPEN') {
      break;
    }

    const openTok = tok;
    idx++;

    if (idx >= tokens.length || tokens[idx].kind !== 'WORD') {
      const errTok = tokens[idx] ?? openTok;
      throw new ParseError(
        'Expected header tag name after "["',
        errTok.line,
        errTok.column,
        text,
      );
    }

    const tagNameTok = tokens[idx];
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(tagNameTok.value)) {
      throw new ParseError(
        `Invalid PDN tag name '${tagNameTok.value}'`,
        tagNameTok.line,
        tagNameTok.column,
        text,
      );
    }
    idx++;

    if (idx >= tokens.length || tokens[idx].kind !== 'STRING') {
      const errTok = tokens[idx] ?? tagNameTok;
      throw new ParseError(
        `Expected quoted string value for tag '${tagNameTok.value}'`,
        errTok.line,
        errTok.column,
        text,
      );
    }

    const tagValueTok = tokens[idx];
    idx++;

    if (idx >= tokens.length || tokens[idx].kind !== 'TAG_CLOSE') {
      const errTok = tokens[idx] ?? tagValueTok;
      throw new ParseError(
        `Expected closing "]" for tag '${tagNameTok.value}'`,
        errTok.line,
        errTok.column,
        text,
      );
    }

    idx++;
    Object.defineProperty(headers, tagNameTok.value, {
      value: tagValueTok.value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  const moveEntries: PdnMoveEntry[] = [];
  let result: PdnResult | null = null;
  let pendingMoveNumber: number | undefined = undefined;

  while (idx < tokens.length) {
    const tok: PdnToken = tokens[idx];

    if (tok.kind === 'COMMENT') {
      if (moveEntries.length > 0) {
        const prev = moveEntries[moveEntries.length - 1];
        moveEntries[moveEntries.length - 1] = Object.freeze({
          ...prev,
          comment: prev.comment ? `${prev.comment} ${tok.value}` : tok.value,
        });
      }
      idx++;
      continue;
    }

    if (tok.kind === 'MOVE_NUMBER') {
      if (result !== null) {
        throw new ParseError(
          `Unexpected move number '${tok.value}' after game result`,
          tok.line,
          tok.column,
          text,
        );
      }
      const numVal = Number.parseInt(tok.value, 10);
      pendingMoveNumber = Number.isNaN(numVal) ? undefined : numVal;
      idx++;
      continue;
    }

    if (tok.kind === 'RESULT') {
      if (result !== null) {
        throw new ParseError(
          `Duplicate game result token '${tok.value}'`,
          tok.line,
          tok.column,
          text,
        );
      }
      result = tok.value;
      idx++;
      continue;
    }

    if (
      tok.kind === 'TAG_OPEN' ||
      tok.kind === 'TAG_CLOSE' ||
      tok.kind === 'STRING'
    ) {
      throw new ParseError(
        `Unexpected header token '${tok.value}' in move section`,
        tok.line,
        tok.column,
        text,
      );
    }

    if (result !== null) {
      throw new ParseError(
        `Unexpected move '${tok.value}' after game result '${result}'`,
        tok.line,
        tok.column,
        text,
      );
    }

    if (!MOVE_SYNTAX_REGEX.test(tok.value)) {
      throw new ParseError(
        `Invalid move token '${tok.value}' in PDN`,
        tok.line,
        tok.column,
        text,
      );
    }

    moveEntries.push(
      Object.freeze({
        moveNumber: pendingMoveNumber,
        text: tok.value,
        line: tok.line,
        column: tok.column,
      }),
    );
    pendingMoveNumber = undefined;
    idx++;
  }

  const headerResult = headers.Result;
  if (result === null) {
    if (headerResult !== undefined && isPdnResult(headerResult)) {
      result = headerResult;
    } else {
      result = '*';
    }
  }

  return Object.freeze({
    headers: Object.freeze(headers),
    moves: Object.freeze(moveEntries),
    result,
  });
}

export function resolveRulesFromPdn(
  pdn: PdnGame,
  fallbackRules: Rules = ukrainianRules,
): Rules {
  const variantHeader =
    pdn.headers.Rules ?? pdn.headers.Variant ?? pdn.headers.GameType;

  if (variantHeader === undefined) {
    if (pdn.moves.length > 0 && /^\d/.test(pdn.moves[0].text)) {
      for (let i = 0; i < pdn.moves.length; i++) {
        const nums = pdn.moves[i].text.match(/\d+/g);
        if (nums && nums.some((n) => Number.parseInt(n, 10) > 32)) {
          return internationalRules;
        }
      }
      return englishRules;
    }
    return fallbackRules;
  }

  const normalized = variantHeader.trim().toLowerCase();
  if (
    normalized === 'ukrainian' ||
    normalized === '25' ||
    normalized.startsWith('25,')
  ) {
    return ukrainianRules;
  }
  if (
    normalized === 'english' ||
    normalized === '21' ||
    normalized.startsWith('21,')
  ) {
    return englishRules;
  }
  if (
    normalized === 'international' ||
    normalized === '20' ||
    normalized.startsWith('20,')
  ) {
    return internationalRules;
  }

  throw new ParseError(
    `Unknown or unsupported rules variant '${variantHeader}' in PDN`,
  );
}

export function replayPdn(
  pdnOrText: PdnGame | string,
  overrideRules?: Rules,
): ReplayedPdnGame {
  const pdn = typeof pdnOrText === 'string' ? parsePdn(pdnOrText) : pdnOrText;
  const rules = overrideRules ?? resolveRulesFromPdn(pdn);
  const game = new Game(rules);
  const appliedMoves: Move[] = [];
  const steps: ReplayedPdnStep[] = [];

  for (let i = 0; i < pdn.moves.length; i++) {
    const entry = pdn.moves[i];
    const currentStatus = game.status();
    if (currentStatus.kind !== 'ongoing') {
      throw new ParseError(
        `Move '${entry.text}' appears after game already ended (${currentStatus.kind})`,
        entry.line,
        entry.column,
        typeof pdnOrText === 'string' ? pdnOrText : entry.text,
      );
    }
    const move = parseMove(entry.text, game.position, entry.line, entry.column);
    const formatted = formatMove(move, rules);
    game.play(move);
    appliedMoves.push(move);
    steps.push(
      Object.freeze({
        plyIndex: i + 1,
        moveText: formatted,
        move,
        positionAfter: game.position,
      }),
    );
  }

  return Object.freeze({
    pdn,
    rules,
    appliedMoves: Object.freeze(appliedMoves),
    steps: Object.freeze(steps),
    finalPosition: game.position,
    finalStatus: game.status(),
  });
}
