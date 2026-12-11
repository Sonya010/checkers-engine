import { describe, expect, it } from 'vitest';
import { createBotFromSpec } from '../../src/cli/commands/botmatch.js';
import { parseCliArgs } from '../../src/cli/index.js';
import { ParseError } from '../../src/notation/errors.js';
import { formatMove, parseMove } from '../../src/notation/move-notation.js';
import { formatPdn } from '../../src/notation/pdn/formatter.js';
import {
  parsePdn,
  replayPdn,
  resolveRulesFromPdn,
} from '../../src/notation/pdn/parser.js';
import { BoardBuilder } from '../../src/rules/board-builder.js';
import {
  IllegalMoveError,
  InvalidPositionError,
  UnknownVariantError,
} from '../../src/rules/errors.js';
import { Game } from '../../src/rules/game.js';
import {
  createCustomPosition,
  createInitialPosition,
} from '../../src/rules/position.js';
import { Piece, Rules } from '../../src/rules/types.js';
import {
  englishRules,
  getRulesById,
  internationalRules,
  ukrainianRules,
} from '../../src/rules/variants/index.js';
import { NoLegalMoveError } from '../../src/search/errors.js';
import { createEvaluationWeights } from '../../src/search/evaluation.js';
import { IterativeBot } from '../../src/search/iterative-bot.js';
import { MinimaxBot } from '../../src/search/minimax-bot.js';
import { RandomBot } from '../../src/search/random-bot.js';
import {
  generateOpeningPosition,
  playBotGame,
  runTournament,
} from '../../src/search/tournament.js';
import { TranspositionTable } from '../../src/search/transposition-table.js';
import { sq } from '../helpers/sq.js';

describe('Negative matrix: notation and PDN', () => {
  it('rejects opponent moves, quiet moves when capture is mandatory, and moves after game end in parseMove', () => {
    const start = createInitialPosition(ukrainianRules);
    expect(() => parseMove('b6-a5', start)).toThrow(ParseError);
    expect(() => parseMove('b6-a5', start)).toThrow(/Quiet move 'b6-a5' is not legal/);

    const mandatoryCap = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('g3'))
      .blackMan(sq('d4'))
      .build();
    expect(() => parseMove('g3-h4', mandatoryCap)).toThrow(ParseError);
    expect(() => parseMove('g3-h4', mandatoryCap)).toThrow(/Quiet move 'g3-h4' is not legal/);

    const wonPos = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('c3'))
      .build();
    expect(() => parseMove('b6-a5', wonPos)).toThrow(ParseError);
    expect(() => parseMove('b6-a5', wonPos)).toThrow(/is not legal in the current position/);

    const drawnPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('a1'))
      .blackKing(sq('h8'))
      .endgameHalfMoves(10)
      .build();
    expect(() => parseMove('a1-b2', drawnPos)).toThrow(ParseError);
    expect(() => parseMove('a1-b2', drawnPos)).toThrow(/is not legal in the current position/);
  });

  it.each<[string, () => string, RegExp]>([
    [
      'empty move path',
      () => formatMove({ from: sq('c3'), path: [], captured: [], promotes: false }, ukrainianRules),
      /at least one destination square/,
    ],
    [
      'out-of-range destination on 8x8',
      () => formatMove({ from: sq('c3'), path: [32], captured: [], promotes: false }, ukrainianRules),
      /out of range/,
    ],
    [
      'fractional origin square',
      () => formatMove({ from: 1.5, path: [sq('d4')], captured: [], promotes: false }, ukrainianRules),
      /out of range/,
    ],
    [
      'out-of-range destination on 10x10',
      () => formatMove({ from: 0, path: [50], captured: [], promotes: false }, internationalRules),
      /out of range/,
    ],
  ])('rejects invalid Move in formatMove (%s) with RangeError', (_label, action, pattern) => {
    expect(action).toThrow(RangeError);
    expect(action).toThrow(pattern);
  });

  it('rejects bad entries inside multi-move collections in formatPdn', () => {
    expect(() =>
      formatPdn({
        headers: { Event: 'Valid' },
        moves: [{ text: 'c3-d4' }, { text: '1-0' }],
        result: '*',
      }),
    ).toThrow(/Invalid PDN move text '1-0'/);

    expect(() =>
      formatPdn({
        headers: { Event: 'Valid', 'Bad Header': 'x' },
        moves: [{ text: 'c3-d4' }],
        result: '*',
      }),
    ).toThrow(/Invalid PDN header name 'Bad Header'/);
  });

  it('rejects mismatched rules override and moves after a win or clock draw in replayPdn', () => {
    const uaPdnObj = parsePdn('[Rules "ukrainian"]\n\n1. c3-d4 b6-a5 *');
    expect(() => replayPdn(uaPdnObj, englishRules)).toThrow(
      expect.objectContaining({ name: 'ParseError', line: 3, column: 4 }),
    );

    expect(() =>
      resolveRulesFromPdn(parsePdn('[Variant "checkers99"]\n*')),
    ).toThrow(/Unknown or unsupported rules variant 'checkers99'/);
  });
});

describe('Negative matrix: rules, Position, BoardBuilder, and hand-built Rules', () => {
  it('rejects illegal moves in Position.apply after win, after draw, and for opponent pieces without mutating state', () => {
    const start = createInitialPosition(ukrainianRules);
    const startKey = start.repetitionKey;
    expect(() =>
      start.apply({ from: sq('b6'), path: [sq('a5')], captured: [], promotes: false }),
    ).toThrow(IllegalMoveError);
    expect(start.repetitionKey).toBe(startKey);

    const wonPos = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('c3'))
      .build();
    expect(() =>
      wonPos.apply({ from: sq('c3'), path: [sq('d4')], captured: [], promotes: false }),
    ).toThrow(IllegalMoveError);

    const drawnPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('a1'))
      .blackKing(sq('h8'))
      .endgameHalfMoves(10)
      .build();
    expect(() =>
      drawnPos.apply({ from: sq('a1'), path: [sq('b2')], captured: [], promotes: false }),
    ).toThrow(IllegalMoveError);
  });

  it('rejects moves in Game.play after win and after clock draw while preserving Game state', () => {
    const beforeWin = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'))
      .blackMan(sq('d4'))
      .build();
    const wonGame = new Game(beforeWin);
    wonGame.play(parseMove('c3:e5', wonGame.position));
    expect(wonGame.status()).toEqual({ kind: 'win', winner: 'white' });
    expect(() =>
      wonGame.play({ from: sq('e5'), path: [sq('f6')], captured: [], promotes: false }),
    ).toThrow(/Cannot play move when game status is win/);
    expect(wonGame.moves).toHaveLength(1);

    const beforeClockDraw = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('a1'))
      .blackKing(sq('h8'))
      .endgameHalfMoves(9)
      .build();
    const drawnGame = new Game(beforeClockDraw);
    drawnGame.play(parseMove('a1-b2', drawnGame.position));
    expect(drawnGame.status()).toEqual({ kind: 'draw', reason: 'endgame-limit' });
    expect(() =>
      drawnGame.play({ from: sq('h8'), path: [sq('g7')], captured: [], promotes: false }),
    ).toThrow(/Cannot play move when game status is draw/);
    expect(drawnGame.moves).toHaveLength(1);
  });

  it.each<[string, () => unknown, RegExp]>([
    [
      'BoardBuilder fractional square',
      () => new BoardBuilder(ukrainianRules).place(1.5, 'white'),
      /Square 1\.5 is out of bounds/,
    ],
    [
      'BoardBuilder NaN square',
      () => new BoardBuilder(ukrainianRules).place(Number.NaN, 'white'),
      /Square NaN is out of bounds/,
    ],
    [
      'BoardBuilder fractional kingMoveHalfMoves',
      () => new BoardBuilder(ukrainianRules).kingMoveHalfMoves(1.5),
      /kingMoveHalfMoves must be a non-negative integer/,
    ],
    [
      'BoardBuilder NaN endgameHalfMoves',
      () => new BoardBuilder(ukrainianRules).endgameHalfMoves(Number.NaN),
      /endgameHalfMoves must be a non-negative integer/,
    ],
    [
      'BoardBuilder multi-square collection with promotion square',
      () => new BoardBuilder(ukrainianRules).whiteMan(sq('c3'), sq('b8')),
      /white man cannot be placed on its promotion square/,
    ],
    [
      'createCustomPosition Map fractional square',
      () =>
        createCustomPosition({
          rules: ukrainianRules,
          pieces: new Map<number, Piece>([[1.5, { color: 'white', kind: 'man' }]]),
        }),
      /Square index 1\.5 is out of bounds/,
    ],
    [
      'createCustomPosition NaN kingMoveHalfMoves',
      () =>
        createCustomPosition({
          rules: ukrainianRules,
          pieces: new Map(),
          kingMoveHalfMoves: Number.NaN,
        }),
      /kingMoveHalfMoves must be a non-negative integer/,
    ],
    [
      'createCustomPosition Infinity endgameHalfMoves',
      () =>
        createCustomPosition({
          rules: ukrainianRules,
          pieces: new Map(),
          endgameHalfMoves: Number.POSITIVE_INFINITY,
        }),
      /endgameHalfMoves must be a non-negative integer/,
    ],
    [
      'createCustomPosition invalid turn',
      () =>
        createCustomPosition({
          rules: ukrainianRules,
          pieces: new Map(),
          turn: 'red' as 'white',
        }),
      /Invalid turn color 'red'/,
    ],
    [
      'createCustomPosition invalid piece color',
      () =>
        createCustomPosition({
          rules: ukrainianRules,
          pieces: new Map([[sq('c3'), { color: 'blue' as 'white', kind: 'man' }]]),
        }),
      /Invalid piece color 'blue'/,
    ],
    [
      'createCustomPosition invalid piece kind',
      () =>
        createCustomPosition({
          rules: ukrainianRules,
          pieces: new Map([[sq('c3'), { color: 'white', kind: 'queen' as 'king' }]]),
        }),
      /Invalid piece kind 'queen'/,
    ],
  ])('rejects invalid position construction (%s) with InvalidPositionError', (_label, action, pattern) => {
    expect(action).toThrow(InvalidPositionError);
    expect(action).toThrow(pattern);
  });

  it.each<[string, Rules, RegExp]>([
    [
      'boardSize 9',
      { ...ukrainianRules, boardSize: 9 as 8 },
      /Invalid rules\.boardSize/,
    ],
    [
      'invalid coordinateFormat',
      { ...ukrainianRules, coordinateFormat: 'hex' as 'algebraic' },
      /Invalid rules\.coordinateFormat/,
    ],
    [
      'invalid firstMover',
      { ...ukrainianRules, firstMover: 'red' as 'white' },
      /Invalid rules\.firstMover/,
    ],
    [
      'non-boolean kingsFly',
      { ...ukrainianRules, kingsFly: 'yes' as unknown as boolean },
      /Invalid rules\.kingsFly/,
    ],
    [
      'invalid captureChoice',
      { ...ukrainianRules, captureChoice: 'longest' as 'any' },
      /Invalid rules\.captureChoice/,
    ],
    [
      'invalid promotionDuringCapture',
      { ...ukrainianRules, promotionDuringCapture: 'never' as 'ends-move' },
      /Invalid rules\.promotionDuringCapture/,
    ],
    [
      'occurrencesForDraw 0',
      { ...ukrainianRules, draw: { ...ukrainianRules.draw, occurrencesForDraw: 0 } },
      /Invalid rules\.draw\.occurrencesForDraw/,
    ],
    [
      'kingMovesWithoutCaptureLimit -3',
      { ...ukrainianRules, draw: { ...ukrainianRules.draw, kingMovesWithoutCaptureLimit: -3 } },
      /Invalid rules\.draw\.kingMovesWithoutCaptureLimit/,
    ],
    [
      'endgame singleKingVsOneKingLimit 0',
      {
        ...ukrainianRules,
        draw: {
          ...ukrainianRules.draw,
          endgame: {
            enabled: true,
            singleKingVsOneKingLimit: 0,
            singleKingVsTwoOrFewerLimit: 5,
          },
        },
      },
      /Invalid rules\.draw\.endgame\.singleKingVsOneKingLimit/,
    ],
    [
      'endgame singleKingVsTwoOrFewerLimit -1',
      {
        ...ukrainianRules,
        draw: {
          ...ukrainianRules.draw,
          endgame: {
            enabled: true,
            singleKingVsOneKingLimit: 5,
            singleKingVsTwoOrFewerLimit: -1,
          },
        },
      },
      /Invalid rules\.draw\.endgame\.singleKingVsTwoOrFewerLimit/,
    ],
    [
      'endgame singleKingVsThreeLimit 0',
      {
        ...ukrainianRules,
        draw: {
          ...ukrainianRules.draw,
          endgame: {
            enabled: true,
            singleKingVsOneKingLimit: 5,
            singleKingVsTwoOrFewerLimit: 5,
            singleKingVsThreeLimit: 0,
          },
        },
      },
      /Invalid rules\.draw\.endgame\.singleKingVsThreeLimit/,
    ],
  ])('rejects invalid hand-built Rules (%s) with InvalidPositionError', (_label, badRules, pattern) => {
    expect(() => createInitialPosition(badRules)).toThrow(InvalidPositionError);
    expect(() => createInitialPosition(badRules)).toThrow(pattern);
    expect(() => new BoardBuilder(badRules)).toThrow(InvalidPositionError);
  });

  it('normalizes trimmed case-insensitive ids and rejects empty or unknown variant ids in getRulesById', () => {
    expect(getRulesById('  Ukrainian  ')).toBe(ukrainianRules);
    expect(() => getRulesById('')).toThrow(UnknownVariantError);
    expect(() => getRulesById('   ')).toThrow(UnknownVariantError);
    expect(() => getRulesById('brazilian')).toThrow(
      /Unsupported or unknown rules variant: brazilian/,
    );
  });

  it('rejects non-positive and non-integer searchKeyWithCap arguments', () => {
    const pos = createInitialPosition(ukrainianRules);
    expect(() => pos.searchKeyWithCap(0)).toThrow(RangeError);
    expect(() => pos.searchKeyWithCap(1.5)).toThrow(RangeError);
    expect(() => pos.searchKeyWithCap(Number.NaN)).toThrow(RangeError);
  });
});

describe('Negative matrix: search, tournament, and CLI argument validation', () => {
  it('throws NoLegalMoveError from all bots on clock-drawn positions as well as won positions', () => {
    const drawnPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('a1'))
      .blackKing(sq('h8'))
      .endgameHalfMoves(10)
      .build();

    expect(() => new RandomBot(1).chooseMove(drawnPos)).toThrow(NoLegalMoveError);
    expect(() => new MinimaxBot(2).search(drawnPos)).toThrow(NoLegalMoveError);
    expect(() => new IterativeBot({ timeMs: 50 }).search(drawnPos)).toThrow(
      NoLegalMoveError,
    );
  });

  it.each<[string, () => unknown, RegExp]>([
    ['generateOpeningPosition negative plies', () => generateOpeningPosition(ukrainianRules, -1, 1), /randomPlies must be a non-negative integer/],
    ['generateOpeningPosition NaN seed', () => generateOpeningPosition(ukrainianRules, 2, Number.NaN), /seed must be a safe integer/],
    ['playBotGame maxPlies 0', () => playBotGame(ukrainianRules, new RandomBot(1), new RandomBot(2), 0), /maxPlies must be a positive integer/],
    [
      'runTournament openingRandomPlies -1',
      () =>
        runTournament({
          rules: ukrainianRules,
          playerA: { name: 'a', createBot: (s) => new RandomBot(s) },
          playerB: { name: 'b', createBot: (s) => new RandomBot(s) },
          rounds: 1,
          openingRandomPlies: -1,
        }),
      /openingRandomPlies must be a non-negative integer/,
    ],
    [
      'runTournament maxPliesPerGame Infinity',
      () =>
        runTournament({
          rules: ukrainianRules,
          playerA: { name: 'a', createBot: (s) => new RandomBot(s) },
          playerB: { name: 'b', createBot: (s) => new RandomBot(s) },
          rounds: 1,
          maxPliesPerGame: Number.POSITIVE_INFINITY,
        }),
      /maxPliesPerGame must be a positive integer/,
    ],
    ['createEvaluationWeights Infinity weight', () => createEvaluationWeights({ kingValue: Number.POSITIVE_INFINITY }), /weights\.kingValue must be a finite number/],
    ['TranspositionTable fractional maxEntries', () => new TranspositionTable(128.5), /ttMaxEntries must be a positive integer/],
    ['RandomBot fractional seed', () => new RandomBot(3.14), /seed must be a safe integer/],
  ])('rejects invalid numeric options (%s) with RangeError', (_label, action, pattern) => {
    expect(action).toThrow(RangeError);
    expect(action).toThrow(pattern);
  });

  it.each<[string, string[], RegExp]>([
    ['missing value for --rules', ['botmatch', '--rules'], /Missing value for '--rules'/],
    ['missing value for --white', ['botmatch', '--white'], /Missing value for '--white'/],
    ['missing value for --black', ['botmatch', '--black'], /Missing value for '--black'/],
    ['missing value for --seed', ['botmatch', '--seed'], /Missing value for '--seed'/],
    ['non-numeric --seed', ['botmatch', '--seed', 'abc'], /Invalid value 'abc' for '--seed'/],
    ['trailing chars in --seed', ['botmatch', '--seed', '12abc'], /Invalid value '12abc' for '--seed'/],
    ['human white in botmatch', ['botmatch', '--white', 'human'], /'--white human' is not supported in botmatch/],
    ['human black in botmatch', ['botmatch', '--black', 'human'], /'--black human' is not supported in botmatch/],
    ['unknown flag', ['botmatch', '--bogus'], /Unknown option '--bogus'/],
  ])('records descriptive CLI error without throwing in parseCliArgs (%s)', (_label, argv, pattern) => {
    const parsed = parseCliArgs(argv);
    expect(parsed.error).toMatch(pattern);
  });

  it.each<[string, string, RegExp]>([
    ['minimax non-numeric depth', 'minimax:abc', /Invalid minimax depth 'abc'/],
    ['minimax trailing chars', 'minimax:3abc', /Invalid minimax depth '3abc'/],
    ['minimax depth 0', 'minimax:0', /minimax depth must be a positive integer/],
    ['minimax depth above CLI cap', 'minimax:11', /Minimax depth must be between 1 and 10/],
    ['iterative non-numeric time', 'iterative:abc', /Invalid iterative timeMs 'abc'/],
    ['iterative zero time', 'iterative:0', /iterative timeMs must be a positive integer/],
    ['random non-numeric seed', 'random:abc', /Invalid random seed 'abc'/],
    ['extra colon in spec', 'minimax:3:extra', /Invalid bot specification/],
    ['unknown bot type', 'stockfish:4', /Unknown bot specification 'stockfish:4'/],
  ])('rejects malformed CLI bot specification (%s)', (_label, spec, pattern) => {
    expect(() => createBotFromSpec(spec, 1)).toThrow(pattern);
  });
});
