import { formatMove } from '../../notation/move-notation.js';
import { formatGameAsPdn } from '../../notation/pdn/formatter.js';
import { Game } from '../../rules/game.js';
import { GameStatus, Rules } from '../../rules/types.js';
import { assertSafeInteger } from '../../search/config.js';
import { IterativeBot } from '../../search/iterative-bot.js';
import { MinimaxBot } from '../../search/minimax-bot.js';
import { RandomBot } from '../../search/random-bot.js';
import {
  DEFAULT_MAX_PLIES_PER_GAME,
  playBotGame,
} from '../../search/tournament.js';
import { Bot, DEFAULT_SEARCH_DEPTH } from '../../search/types.js';

export const MAX_CLI_SEARCH_DEPTH = 10;
export const DEFAULT_ITERATIVE_TIME_MS = 200;
export const BLACK_BOT_SEED_OFFSET = 1000;

export interface BotMatchOptions {
  readonly rules: Rules;
  readonly whiteSpec: string;
  readonly blackSpec: string;
  readonly seed?: number;
  readonly maxPlies?: number;
}

export interface BotMatchResult {
  readonly game: Game;
  readonly status: GameStatus;
  readonly moveList: readonly string[];
  readonly pdn: string;
}

function parseStrictPositiveInt(
  raw: string,
  label: string,
  spec: string,
): number {
  if (!/^\d+$/.test(raw)) {
    throw new RangeError(`Invalid ${label} '${raw}' in bot specification '${spec}'`);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(
      `${label} must be a positive integer, got '${raw}' in '${spec}'`,
    );
  }
  return value;
}

function parseStrictSignedInt(
  raw: string,
  label: string,
  spec: string,
): number {
  if (!/^-?\d+$/.test(raw)) {
    throw new RangeError(`Invalid ${label} '${raw}' in bot specification '${spec}'`);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(
      `${label} must be a safe integer, got '${raw}' in '${spec}'`,
    );
  }
  return value;
}

export function createBotFromSpec(spec: string, seed: number = 1): Bot {
  const validDefaultSeed = assertSafeInteger(seed, 'seed');
  const normalized = spec.trim().toLowerCase();
  const parts = normalized.split(':');

  if (parts.length > 2) {
    throw new RangeError(`Invalid bot specification '${spec}'`);
  }

  const kind = parts[0];
  const rawParam = parts[1];

  if (kind === 'random') {
    if (rawParam === undefined) {
      return new RandomBot(validDefaultSeed);
    }
    const customSeed = parseStrictSignedInt(rawParam, 'random seed', spec);
    return new RandomBot(customSeed);
  }

  if (kind === 'minimax') {
    if (rawParam === undefined) {
      return new MinimaxBot({ depth: DEFAULT_SEARCH_DEPTH });
    }
    const depth = parseStrictPositiveInt(rawParam, 'minimax depth', spec);
    if (depth > MAX_CLI_SEARCH_DEPTH) {
      throw new RangeError(
        `Minimax depth must be between 1 and ${MAX_CLI_SEARCH_DEPTH}, got ${depth}`,
      );
    }
    return new MinimaxBot({ depth });
  }

  if (kind === 'iterative') {
    if (rawParam === undefined) {
      return new IterativeBot({ timeMs: DEFAULT_ITERATIVE_TIME_MS });
    }
    const timeMs = parseStrictPositiveInt(rawParam, 'iterative timeMs', spec);
    return new IterativeBot({ timeMs });
  }

  throw new Error(`Unknown bot specification '${spec}'`);
}

export function runBotMatch(options: BotMatchOptions): BotMatchResult {
  const seed = assertSafeInteger(options.seed ?? 1, 'seed');
  const maxPlies = options.maxPlies ?? DEFAULT_MAX_PLIES_PER_GAME;
  const whiteBot = createBotFromSpec(options.whiteSpec, seed);
  const blackBot = createBotFromSpec(
    options.blackSpec,
    seed + BLACK_BOT_SEED_OFFSET,
  );

  const played = playBotGame(options.rules, whiteBot, blackBot, maxPlies);
  const moveList = Object.freeze(
    played.game.moves.map((move) => formatMove(move, options.rules)),
  );

  const pdn = formatGameAsPdn(
    played.game,
    {
      Event: 'Bot Match',
      White: options.whiteSpec,
      Black: options.blackSpec,
      Rules: options.rules.id,
    },
    played.status,
  );

  return Object.freeze({
    game: played.game,
    status: played.status,
    moveList,
    pdn,
  });
}
