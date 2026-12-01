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
import {
  englishRules,
  getRulesById,
  internationalRules,
  ukrainianRules,
} from '../../../src/rules/variants/index.js';
import { sq } from '../../helpers/sq.js';

describe('Position state transitions, BoardBuilder, Game, and negative checks', () => {
  it('returns a new immutable Position without mutating the previous position', () => {
    const initial = createInitialPosition(ukrainianRules);
    const move = parseMove('c3-d4', initial);
    const next = initial.apply(move);

    expect(next).not.toBe(initial);
    expect(initial.pieceAt(sq('c3'))).toEqual({ color: 'white', kind: 'man' });
    expect(initial.pieceAt(sq('d4'))).toBeNull();
    expect(next.pieceAt(sq('c3'))).toBeNull();
    expect(next.pieceAt(sq('d4'))).toEqual({ color: 'white', kind: 'man' });
    expect(initial.pieceAt(-1)).toBeNull();
    expect(initial.pieceAt(99)).toBeNull();
  });

  it('switches turn after applying a legal move', () => {
    const initial = createInitialPosition(ukrainianRules);
    expect(initial.turn).toBe('white');
    const afterWhite = initial.apply(parseMove('c3-d4', initial));
    expect(afterWhite.turn).toBe('black');
    const afterBlack = afterWhite.apply(parseMove('b6-a5', afterWhite));
    expect(afterBlack.turn).toBe('white');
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

  it('rejects a capture whose captured list or promotes flag does not match the legal move (S5)', () => {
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

  it('supports BoardBuilder remove and clear and rejects invalid placements or clocks', () => {
    const builder = new BoardBuilder(ukrainianRules)
      .whiteMan(sq('c3'), sq('e3'))
      .blackMan(sq('d6'))
      .remove(sq('e3'));

    const pos = builder.build();
    expect(pos.pieceAt(sq('c3'))).toEqual({ color: 'white', kind: 'man' });
    expect(pos.pieceAt(sq('e3'))).toBeNull();

    builder.clear();
    expect(builder.build().pieceAt(sq('c3'))).toBeNull();

    expect(() => new BoardBuilder(ukrainianRules).place(-1, 'white')).toThrow(
      InvalidPositionError,
    );
    expect(() => new BoardBuilder(ukrainianRules).place(32, 'white')).toThrow(
      InvalidPositionError,
    );
    expect(() =>
      new BoardBuilder(ukrainianRules).whiteMan(sq('b8')),
    ).toThrow(InvalidPositionError);
    expect(() =>
      new BoardBuilder(ukrainianRules).blackMan(sq('a1')),
    ).toThrow(InvalidPositionError);
    expect(() =>
      new BoardBuilder(ukrainianRules).kingMoveHalfMoves(-1),
    ).toThrow(InvalidPositionError);
    expect(() =>
      new BoardBuilder(ukrainianRules).endgameHalfMoves(-1),
    ).toThrow(InvalidPositionError);
  });

  it('rejects invalid inputs in createCustomPosition and unknown ids in getRulesById', () => {
    expect(() =>
      createCustomPosition({
        rules: ukrainianRules,
        pieces: [null],
      }),
    ).toThrow(InvalidPositionError);

    expect(() =>
      createCustomPosition({
        rules: ukrainianRules,
        pieces: new Map([[99, { color: 'white', kind: 'man' }]]),
      }),
    ).toThrow(InvalidPositionError);

    expect(() =>
      createCustomPosition({
        rules: ukrainianRules,
        pieces: new Map(),
        kingMoveHalfMoves: -2,
      }),
    ).toThrow(InvalidPositionError);

    expect(() =>
      createCustomPosition({
        rules: ukrainianRules,
        pieces: new Map(),
        endgameHalfMoves: -2,
      }),
    ).toThrow(InvalidPositionError);

    expect(getRulesById('ukrainian')).toBe(ukrainianRules);
    expect(getRulesById('english')).toBe(englishRules);
    expect(getRulesById('international')).toBe(internationalRules);
    expect(() => getRulesById('russian')).toThrow(UnknownVariantError);
  });
});
