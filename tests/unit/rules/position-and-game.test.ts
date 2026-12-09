import { describe, expect, it } from 'vitest';
import { parseMove } from '../../../src/notation/move-notation.js';
import { BoardBuilder } from '../../../src/rules/board-builder.js';
import {
  IllegalMoveError,
  InvalidPositionError,
  UnknownVariantError,
} from '../../../src/rules/errors.js';
import { Game } from '../../../src/rules/game.js';
import {
  createCustomPosition,
  createInitialPosition,
} from '../../../src/rules/position.js';
import { Piece, Position } from '../../../src/rules/types.js';
import {
  englishRules,
  getRulesById,
  internationalRules,
  ukrainianRules,
} from '../../../src/rules/variants/index.js';
import { sq, sqEn } from '../../helpers/sq.js';

describe('Position state transitions and immutability', () => {
  it('returns a new Position without mutating the previous position', () => {
    const initial = createInitialPosition(ukrainianRules);
    const move = parseMove('c3-d4', initial);
    const next = initial.apply(move);

    expect(next).not.toBe(initial);
    expect(initial.pieceAt(sq('c3'))).toEqual({ color: 'white', kind: 'man' });
    expect(initial.pieceAt(sq('d4'))).toBeNull();
    expect(next.pieceAt(sq('c3'))).toBeNull();
    expect(next.pieceAt(sq('d4'))).toEqual({ color: 'white', kind: 'man' });
  });

  it('returns null from pieceAt for out-of-range and non-integer square indices', () => {
    const pos = new BoardBuilder(englishRules).whiteKing(5).build();
    expect(pos.pieceAt(-1)).toBeNull();
    expect(pos.pieceAt(99)).toBeNull();
    expect(pos.pieceAt(1.5)).toBeNull();
    expect(pos.pieceAt(Number.NaN)).toBeNull();
    expect(pos.pieceAt(Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('switches turn after applying a legal move', () => {
    const initial = createInitialPosition(ukrainianRules);
    expect(initial.turn).toBe('white');
    const afterWhite = initial.apply(parseMove('c3-d4', initial));
    expect(afterWhite.turn).toBe('black');
    const afterBlack = afterWhite.apply(parseMove('b6-a5', afterWhite));
    expect(afterBlack.turn).toBe('white');
  });

  it('updates incremental repetitionKey accurately when a man promotes', () => {
    const beforeQuietPromo = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c7'))
      .blackKing(sq('a1'))
      .build();
    const afterQuietPromo = beforeQuietPromo.apply(
      parseMove('c7-b8', beforeQuietPromo),
    );
    const rebuiltQuiet = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteKing(sq('b8'))
      .blackKing(sq('a1'))
      .build();
    expect(afterQuietPromo.repetitionKey).toBe(rebuiltQuiet.repetitionKey);

    const beforeCapPromo = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('b6'))
      .blackMan(sq('c7'))
      .blackKing(sq('a1'))
      .build();
    const afterCapPromo = beforeCapPromo.apply(
      parseMove('b6:d8', beforeCapPromo),
    );
    const rebuiltCap = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteKing(sq('d8'))
      .blackKing(sq('a1'))
      .build();
    expect(afterCapPromo.repetitionKey).toBe(rebuiltCap.repetitionKey);
  });

  it('throws IllegalMoveError for unreachable quiet moves', () => {
    const initial = createInitialPosition(ukrainianRules);
    expect(() =>
      initial.apply({
        from: sq('c3'),
        path: [sq('c5')],
        captured: [],
        promotes: false,
      }),
    ).toThrow(IllegalMoveError);
  });

  it('rejects a capture whose captured list or promotes flag does not match the legal move', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'))
      .blackMan(sq('d4'), sq('h8'))
      .build();

    expect(() =>
      pos.apply({
        from: sq('c3'),
        path: [sq('e5')],
        captured: [],
        promotes: false,
      }),
    ).toThrow(IllegalMoveError);

    expect(() =>
      pos.apply({
        from: sq('c3'),
        path: [sq('e5')],
        captured: [sq('d4')],
        promotes: true,
      }),
    ).toThrow(IllegalMoveError);

    const enCap = new BoardBuilder(englishRules)
      .turn('white')
      .whiteMan(sqEn(21))
      .blackMan(sqEn(17), sqEn(5))
      .build();

    expect(() =>
      enCap.apply({
        from: sqEn(21),
        path: [sqEn(14)],
        captured: [sqEn(5)],
        promotes: false,
      }),
    ).toThrow(IllegalMoveError);

    expect(() =>
      enCap.apply({
        from: sqEn(21),
        path: [sqEn(14)],
        captured: [sqEn(17), sqEn(5)],
        promotes: false,
      }),
    ).toThrow(IllegalMoveError);

    expect(() =>
      enCap.apply({
        from: sqEn(21),
        path: [sqEn(14), sqEn(10)],
        captured: [sqEn(17)],
        promotes: false,
      }),
    ).toThrow(IllegalMoveError);

    const multiCap = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('a3'))
      .blackMan(sq('b4'), sq('d6'))
      .build();
    expect(() =>
      multiCap.apply({
        from: sq('a3'),
        path: [sq('c5'), sq('a7')],
        captured: [sq('b4'), sq('d6')],
        promotes: false,
      }),
    ).toThrow(IllegalMoveError);
  });

  it('declares win when the opponent has no pieces remaining', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'))
      .blackMan(sq('d4'))
      .build();

    const afterCapture = pos.apply(parseMove('c3:e5', pos));
    expect(afterCapture.status()).toEqual({
      kind: 'win',
      winner: 'white',
    });
    expect(afterCapture.legalMoves()).toHaveLength(0);
  });

  it('declares win when all remaining opponent pieces are completely blocked', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('black')
      .blackMan(sq('h8'))
      .whiteMan(sq('g7'), sq('f6'))
      .build();

    expect(pos.legalMoves()).toHaveLength(0);
    expect(pos.status()).toEqual({
      kind: 'win',
      winner: 'white',
    });
  });

  it('isolates Position behavior from later mutations to caller-owned Rules objects', () => {
    const mutableRules = { ...englishRules, kingsFly: false };
    const pos = new BoardBuilder(mutableRules)
      .turn('white')
      .whiteKing(sqEn(21))
      .blackMan(sqEn(1))
      .build();
    mutableRules.kingsFly = true;

    const destinations = pos
      .legalMoves()
      .map((m) => m.path[m.path.length - 1])
      .sort((a, b) => a - b);
    expect(destinations).toEqual([sqEn(17), sqEn(25)].sort((a, b) => a - b));

    const mutableDrawRules = {
      ...englishRules,
      draw: { ...englishRules.draw, kingMovesWithoutCaptureLimit: 40 },
    };
    const drawPos = new BoardBuilder(mutableDrawRules)
      .turn('white')
      .whiteKing(sqEn(21))
      .blackKing(sqEn(1))
      .kingMoveHalfMoves(20)
      .build();
    mutableDrawRules.draw.kingMovesWithoutCaptureLimit = 10;

    expect(drawPos.status()).toEqual({ kind: 'ongoing' });
  });

  it.each<[string, () => Position]>([
    ['createInitialPosition', () => createInitialPosition(ukrainianRules)],
    [
      'createCustomPosition',
      () =>
        createCustomPosition({
          rules: ukrainianRules,
          pieces: new Map<number, Piece>([
            [sq('c3'), { color: 'white', kind: 'man' }],
            [sq('f6'), { color: 'black', kind: 'man' }],
          ]),
        }),
    ],
    [
      'BoardBuilder',
      () =>
        new BoardBuilder(ukrainianRules)
          .whiteMan(sq('c3'))
          .blackMan(sq('f6'))
          .build(),
    ],
    [
      'Position.apply',
      () => {
        const start = createInitialPosition(ukrainianRules);
        return start.apply(start.legalMoves()[0]);
      },
    ],
  ])('freezes returned Position instances from %s against external writes', (_entry, make) => {
    const position = make();
    expect(Object.isFrozen(position)).toBe(true);
    expect(() =>
      Object.assign(position, {
        turn: position.turn === 'white' ? 'black' : 'white',
      }),
    ).toThrow(TypeError);
  });
});

describe('Game history, repetition, BoardBuilder, and position factory validation', () => {
  it('declares draw in Game upon threefold repetition and rejects moves after game over', () => {
    const startPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('a1'))
      .blackKing(sq('b8'))
      .whiteMan(sq('c1'))
      .blackMan(sq('h6'))
      .build();

    const game = new Game(startPos);
    expect(game.occurrenceCount()).toBe(1);

    for (let cycle = 0; cycle < 2; cycle++) {
      game.play(parseMove('a1-b2', game.position));
      game.play(parseMove('b8-a7', game.position));
      game.play(parseMove('b2-a1', game.position));
      game.play(parseMove('a7-b8', game.position));
    }

    expect(game.occurrenceCount()).toBe(3);
    expect(game.status()).toEqual({
      kind: 'draw',
      reason: 'repetition',
    });

    expect(() =>
      game.play({
        from: sq('a1'),
        path: [sq('b2')],
        captured: [],
        promotes: false,
      }),
    ).toThrow(IllegalMoveError);
    expect(game.moves).toHaveLength(8);
  });

  it('records exact played Move objects in Game.moves in chronological order', () => {
    const game = new Game(ukrainianRules);
    const first = parseMove('c3-d4', game.position);
    game.play(first);
    const second = parseMove('b6-a5', game.position);
    game.play(second);

    expect(game.moves).toEqual([first, second]);
    expect(game.entries).toHaveLength(2);
    expect(game.entries[0].move).toEqual(first);
    expect(game.entries[1].move).toEqual(second);
  });

  it('keeps Game state, history, and occurrence count unchanged when rejecting an illegal move', () => {
    const game = new Game(ukrainianRules);
    const initialKey = game.position.repetitionKey;

    expect(() =>
      game.play({
        from: sq('c3'),
        path: [sq('c5')],
        captured: [],
        promotes: false,
      }),
    ).toThrow(IllegalMoveError);

    expect(game.position.repetitionKey).toBe(initialKey);
    expect(game.moves).toHaveLength(0);
    expect(game.entries).toHaveLength(0);
    expect(game.occurrenceCount()).toBe(1);
    expect(game.status()).toEqual({ kind: 'ongoing' });
  });

  it('supports BoardBuilder remove and clear', () => {
    const builder = new BoardBuilder(ukrainianRules)
      .whiteMan(sq('c3'), sq('e3'))
      .blackMan(sq('d6'))
      .remove(sq('e3'));

    const pos = builder.build();
    expect(pos.pieceAt(sq('c3'))).toEqual({ color: 'white', kind: 'man' });
    expect(pos.pieceAt(sq('e3'))).toBeNull();

    builder.clear();
    expect(builder.build().pieceAt(sq('c3'))).toBeNull();
  });

  it.each<[string, () => unknown, RegExp]>([
    [
      'BoardBuilder negative square',
      () => new BoardBuilder(ukrainianRules).place(-1, 'white'),
      /Square -1 is out of bounds/,
    ],
    [
      'BoardBuilder square past board end',
      () => new BoardBuilder(ukrainianRules).place(32, 'white'),
      /Square 32 is out of bounds/,
    ],
    [
      'BoardBuilder white man on promotion row',
      () => new BoardBuilder(ukrainianRules).whiteMan(sq('b8')),
      /white man cannot be placed on its promotion square/,
    ],
    [
      'BoardBuilder black man on promotion row',
      () => new BoardBuilder(ukrainianRules).blackMan(sq('a1')),
      /black man cannot be placed on its promotion square/,
    ],
    [
      'BoardBuilder negative kingMoveHalfMoves',
      () => new BoardBuilder(ukrainianRules).kingMoveHalfMoves(-1),
      /kingMoveHalfMoves must be a non-negative integer/,
    ],
    [
      'BoardBuilder negative endgameHalfMoves',
      () => new BoardBuilder(ukrainianRules).endgameHalfMoves(-1),
      /endgameHalfMoves must be a non-negative integer/,
    ],
    [
      'createCustomPosition wrong array length',
      () => createCustomPosition({ rules: ukrainianRules, pieces: [null] }),
      /Custom pieces array length 1 does not match 32/,
    ],
    [
      'createCustomPosition out-of-bounds Map index',
      () =>
        createCustomPosition({
          rules: ukrainianRules,
          pieces: new Map([[99, { color: 'white', kind: 'man' }]]),
        }),
      /Square index 99 is out of bounds/,
    ],
    [
      'createCustomPosition Map white man on promotion square',
      () =>
        createCustomPosition({
          rules: englishRules,
          pieces: new Map<number, Piece>([[sqEn(1), { color: 'white', kind: 'man' }]]),
        }),
      /white man cannot be placed on its promotion square/,
    ],
    [
      'createCustomPosition array black man on promotion square',
      () => {
        const arr: (Piece | null)[] = Array.from({ length: 32 }, () => null);
        arr[sq('a1')] = { color: 'black', kind: 'man' };
        return createCustomPosition({ rules: ukrainianRules, pieces: arr });
      },
      /black man cannot be placed on its promotion square/,
    ],
    [
      'createCustomPosition negative kingMoveHalfMoves',
      () =>
        createCustomPosition({
          rules: ukrainianRules,
          pieces: new Map(),
          kingMoveHalfMoves: -2,
        }),
      /kingMoveHalfMoves must be a non-negative integer/,
    ],
    [
      'createCustomPosition negative endgameHalfMoves',
      () =>
        createCustomPosition({
          rules: ukrainianRules,
          pieces: new Map(),
          endgameHalfMoves: -2,
        }),
      /endgameHalfMoves must be a non-negative integer/,
    ],
  ])('rejects invalid input (%s) with InvalidPositionError and specific reason', (_label, action, pattern) => {
    expect(action).toThrow(InvalidPositionError);
    expect(action).toThrow(pattern);
  });

  it('resolves known variant ids and rejects unknown variant ids', () => {
    expect(getRulesById('ukrainian')).toBe(ukrainianRules);
    expect(getRulesById('english')).toBe(englishRules);
    expect(getRulesById('international')).toBe(internationalRules);
    expect(() => getRulesById('russian')).toThrow(UnknownVariantError);
    expect(() => getRulesById('russian')).toThrow(
      /Unsupported or unknown rules variant: russian/,
    );
  });
});
