import { describe, expect, it } from 'vitest';
import * as PublicApi from '../../src/index.js';
import { ALL_DIRECTIONS, BLACK_FORWARD_DIRS, WHITE_FORWARD_DIRS } from '../../src/rules/board.js';

const EXPECTED_RUNTIME_EXPORTS = [
  'BoardBuilder',
  'DEFAULT_EVALUATION_WEIGHTS',
  'DEFAULT_MAX_PLIES_PER_GAME',
  'DRAW_SCORE',
  'Game',
  'IllegalMoveError',
  'InvalidPositionError',
  'IterativeBot',
  'MinimaxBot',
  'NoLegalMoveError',
  'ParseError',
  'RandomBot',
  'UnknownVariantError',
  'WIN_SCORE',
  'createCustomPosition',
  'createEvaluationWeights',
  'createInitialPosition',
  'englishRules',
  'evaluatePosition',
  'formatGameAsPdn',
  'formatMove',
  'formatPdn',
  'formatSquare',
  'formatSquareAlgebraic',
  'formatSquareNumeric',
  'gameToPdn',
  'generateOpeningPosition',
  'getBoardSquares',
  'getCoordinateFormat',
  'getRulesById',
  'getSquareCoords',
  'internationalRules',
  'movesEqual',
  'parseMove',
  'parsePdn',
  'parseSquare',
  'parseSquareAlgebraic',
  'parseSquareNumeric',
  'playBotGame',
  'replayPdn',
  'resolveRulesFromPdn',
  'runTournament',
  'squareFromCoords',
  'ukrainianRules',
];

describe('Public API exports and immutability contracts', () => {
  it('exports only the documented public runtime API from src/index.ts', () => {
    const actualExports = Object.keys(PublicApi).sort();
    expect(actualExports).toEqual(EXPECTED_RUNTIME_EXPORTS);
    expect(actualExports).not.toContain('PositionImpl');
    expect(actualExports).not.toContain('MoveGenerator');
    expect(actualExports).not.toContain('defaultZobristTable');
    expect(actualExports).not.toContain('TranspositionTable');
  });

  it('freezes direction tables and returned position/game structures against external mutation', () => {
    expect(Object.isFrozen(ALL_DIRECTIONS)).toBe(true);
    expect(Object.isFrozen(WHITE_FORWARD_DIRS)).toBe(true);
    expect(Object.isFrozen(BLACK_FORWARD_DIRS)).toBe(true);

    const pos = PublicApi.createInitialPosition(PublicApi.ukrainianRules);
    expect(Object.isFrozen(pos.status())).toBe(true);
    const moves = pos.legalMoves();
    expect(Object.isFrozen(moves)).toBe(true);
    expect(Object.isFrozen(moves[0])).toBe(true);
    expect(Object.isFrozen(moves[0].path)).toBe(true);

    const game = new PublicApi.Game(pos);
    game.play(moves[0]);
    expect(Object.isFrozen(game.entries)).toBe(true);
    expect(Object.isFrozen(game.entries[0])).toBe(true);
    expect(Object.isFrozen(game.entries[0].move)).toBe(true);
  });
});
