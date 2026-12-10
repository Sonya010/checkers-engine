import { InvalidPositionError } from '../rules/errors.js';
import { Color, GameStatus, Position } from '../rules/types.js';
import { SEARCH_CLOCK_CAP } from '../rules/zobrist.js';
import { createEvaluationWeights, DRAW_SCORE, WIN_SCORE } from './evaluation.js';
import {
  DEFAULT_QUIESCENCE_MAX_DEPTH,
  DEFAULT_TT_MAX_ENTRIES,
  EvaluationWeights,
  SearchCommonOptions,
} from './types.js';

export const INFINITY_SCORE = 1000000;
export const DEFAULT_ITERATIVE_MAX_DEPTH = 12;
export const MIN_TT_MAX_ENTRIES = 128;

export interface ResolvedSearchConfig {
  readonly useMoveOrdering: boolean;
  readonly useTranspositionTable: boolean;
  readonly useQuiescence: boolean;
  readonly quiescenceMaxDepth: number;
  readonly ttMaxEntries: number;
  readonly weights: EvaluationWeights;
}

export function assertPositiveInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer, got ${value}`);
  }
  return value;
}

export function assertNonNegativeInteger(value: number, name: string): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer, got ${value}`);
  }
  return value;
}

export function assertPositiveFiniteNumber(value: number, name: string): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(
      `${name} must be a positive finite number, got ${value}`,
    );
  }
  return value;
}

export function assertSafeInteger(value: number, name: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer, got ${value}`);
  }
  return value;
}

export function resolveSearchConfig(
  options: SearchCommonOptions = {},
): ResolvedSearchConfig {
  const quiescenceMaxDepth = assertNonNegativeInteger(
    options.quiescenceMaxDepth ?? DEFAULT_QUIESCENCE_MAX_DEPTH,
    'quiescenceMaxDepth',
  );
  const ttMaxEntries = assertPositiveInteger(
    options.ttMaxEntries ?? DEFAULT_TT_MAX_ENTRIES,
    'ttMaxEntries',
  );

  return Object.freeze({
    useMoveOrdering: options.useMoveOrdering ?? true,
    useTranspositionTable: options.useTranspositionTable ?? true,
    useQuiescence: options.useQuiescence ?? false,
    quiescenceMaxDepth,
    ttMaxEntries,
    weights: createEvaluationWeights(options.weights),
  });
}

export function evaluateTerminalStatus(
  status: GameStatus,
  turn: Color,
  ply: number,
): number {
  if (status.kind === 'win') {
    return status.winner === turn ? WIN_SCORE - ply : -(WIN_SCORE - ply);
  }
  return DRAW_SCORE;
}

export function computeSearchClockCap(
  depth: number,
  useQuiescence: boolean,
  quiescenceMaxDepth: number,
): number {
  return Math.max(
    SEARCH_CLOCK_CAP,
    depth + 1 + (useQuiescence ? quiescenceMaxDepth : 0),
  );
}

export function bindBotRules(
  boundRulesText: string | null,
  position: Position,
): string {
  const rulesText = JSON.stringify(position.rules);
  if (boundRulesText !== null && boundRulesText !== rulesText) {
    throw new InvalidPositionError(
      'This bot already searched positions with different rules; use a separate bot instance per rules configuration',
    );
  }
  return rulesText;
}
