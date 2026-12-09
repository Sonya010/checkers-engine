import { describe, expect, it } from 'vitest';
import { parseMove } from '../../../src/notation/move-notation.js';
import { BoardBuilder } from '../../../src/rules/board-builder.js';
import {
  resolveDrawReason,
  resolveEndgameHalfMovesLimit,
} from '../../../src/rules/position.js';
import { DrawReason, MaterialCount, Rules } from '../../../src/rules/types.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../../src/rules/variants/index.js';
import { sq, sqEn, sqInt } from '../../helpers/sq.js';

interface DrawLimitCase {
  readonly label: string;
  readonly rules: Rules;
  readonly material: MaterialCount;
  readonly limitHalfMoves: number;
  readonly expectedReason: DrawReason;
  readonly clockType: 'king' | 'endgame';
}

const DRAW_LIMIT_CASES: readonly DrawLimitCase[] = [
  {
    label: 'UA 1K vs 1K (5 moves = 10 half-moves)',
    rules: ukrainianRules,
    material: { whiteMen: 0, whiteKings: 1, blackMen: 0, blackKings: 1, whiteTotal: 1, blackTotal: 1 },
    limitHalfMoves: 10,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'UA 2K vs 1K (5 moves = 10 half-moves)',
    rules: ukrainianRules,
    material: { whiteMen: 0, whiteKings: 2, blackMen: 0, blackKings: 1, whiteTotal: 2, blackTotal: 1 },
    limitHalfMoves: 10,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'UA 1K vs 2K (5 moves = 10 half-moves)',
    rules: ukrainianRules,
    material: { whiteMen: 0, whiteKings: 1, blackMen: 0, blackKings: 2, whiteTotal: 1, blackTotal: 2 },
    limitHalfMoves: 10,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'UA 1K+1M vs 1K (5 moves = 10 half-moves)',
    rules: ukrainianRules,
    material: { whiteMen: 1, whiteKings: 1, blackMen: 0, blackKings: 1, whiteTotal: 2, blackTotal: 1 },
    limitHalfMoves: 10,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'UA 1K vs 1K+1M (5 moves = 10 half-moves)',
    rules: ukrainianRules,
    material: { whiteMen: 0, whiteKings: 1, blackMen: 1, blackKings: 1, whiteTotal: 1, blackTotal: 2 },
    limitHalfMoves: 10,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'UA 3K vs 1K (15 moves = 30 half-moves)',
    rules: ukrainianRules,
    material: { whiteMen: 0, whiteKings: 3, blackMen: 0, blackKings: 1, whiteTotal: 3, blackTotal: 1 },
    limitHalfMoves: 30,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'UA 1K vs 3K (15 moves = 30 half-moves)',
    rules: ukrainianRules,
    material: { whiteMen: 0, whiteKings: 1, blackMen: 0, blackKings: 3, whiteTotal: 1, blackTotal: 3 },
    limitHalfMoves: 30,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'UA king-only moves limit (15 moves = 30 half-moves)',
    rules: ukrainianRules,
    material: { whiteMen: 1, whiteKings: 2, blackMen: 1, blackKings: 2, whiteTotal: 3, blackTotal: 3 },
    limitHalfMoves: 30,
    expectedReason: 'king-moves-limit',
    clockType: 'king',
  },
  {
    label: 'EN 40-move rule (40 moves = 80 half-moves)',
    rules: englishRules,
    material: { whiteMen: 0, whiteKings: 1, blackMen: 0, blackKings: 1, whiteTotal: 1, blackTotal: 1 },
    limitHalfMoves: 80,
    expectedReason: 'king-moves-limit',
    clockType: 'king',
  },
  {
    label: 'INT 1K vs 1K (5 moves = 10 half-moves)',
    rules: internationalRules,
    material: { whiteMen: 0, whiteKings: 1, blackMen: 0, blackKings: 1, whiteTotal: 1, blackTotal: 1 },
    limitHalfMoves: 10,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'INT 1K vs 1K+1M (5 moves = 10 half-moves)',
    rules: internationalRules,
    material: { whiteMen: 0, whiteKings: 1, blackMen: 1, blackKings: 1, whiteTotal: 1, blackTotal: 2 },
    limitHalfMoves: 10,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'INT 3K vs 1K (16 moves = 32 half-moves)',
    rules: internationalRules,
    material: { whiteMen: 0, whiteKings: 3, blackMen: 0, blackKings: 1, whiteTotal: 3, blackTotal: 1 },
    limitHalfMoves: 32,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'INT 2K+1M vs 1K (16 moves = 32 half-moves)',
    rules: internationalRules,
    material: { whiteMen: 1, whiteKings: 2, blackMen: 0, blackKings: 1, whiteTotal: 3, blackTotal: 1 },
    limitHalfMoves: 32,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'INT 1K+2M vs 1K (16 moves = 32 half-moves)',
    rules: internationalRules,
    material: { whiteMen: 2, whiteKings: 1, blackMen: 0, blackKings: 1, whiteTotal: 3, blackTotal: 1 },
    limitHalfMoves: 32,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'INT 1K vs 2K+1M (16 moves = 32 half-moves)',
    rules: internationalRules,
    material: { whiteMen: 0, whiteKings: 1, blackMen: 1, blackKings: 2, whiteTotal: 1, blackTotal: 3 },
    limitHalfMoves: 32,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'INT 1K vs 1K+2M (16 moves = 32 half-moves)',
    rules: internationalRules,
    material: { whiteMen: 0, whiteKings: 1, blackMen: 2, blackKings: 1, whiteTotal: 1, blackTotal: 3 },
    limitHalfMoves: 32,
    expectedReason: 'endgame-limit',
    clockType: 'endgame',
  },
  {
    label: 'INT king-only moves limit (25 moves = 50 half-moves)',
    rules: internationalRules,
    material: { whiteMen: 2, whiteKings: 2, blackMen: 2, blackKings: 2, whiteTotal: 4, blackTotal: 4 },
    limitHalfMoves: 50,
    expectedReason: 'king-moves-limit',
    clockType: 'king',
  },
];

const UKRAINIAN_NO_ENDGAME_LIMIT_CASES: readonly {
  readonly label: string;
  readonly material: MaterialCount;
}[] = [
  {
    label: '1K+2M vs 1K',
    material: { whiteMen: 2, whiteKings: 1, blackMen: 0, blackKings: 1, whiteTotal: 3, blackTotal: 1 },
  },
  {
    label: '2K+1M vs 1K',
    material: { whiteMen: 1, whiteKings: 2, blackMen: 0, blackKings: 1, whiteTotal: 3, blackTotal: 1 },
  },
  {
    label: '1K vs 1K+2M',
    material: { whiteMen: 0, whiteKings: 1, blackMen: 2, blackKings: 1, whiteTotal: 1, blackTotal: 3 },
  },
  {
    label: '1K vs 2K+1M',
    material: { whiteMen: 0, whiteKings: 1, blackMen: 1, blackKings: 2, whiteTotal: 1, blackTotal: 3 },
  },
];

describe('Draw rules and half-move clock transitions', () => {
  it.each(DRAW_LIMIT_CASES)(
    'enforces exact boundary for $label',
    ({ rules, material, limitHalfMoves, expectedReason, clockType }) => {
      if (clockType === 'endgame') {
        expect(resolveEndgameHalfMovesLimit(material, rules.draw)).toBe(
          limitHalfMoves,
        );
        expect(
          resolveDrawReason(material, 0, limitHalfMoves - 1, rules.draw),
        ).toBeNull();
        expect(
          resolveDrawReason(material, 0, limitHalfMoves, rules.draw),
        ).toBe(expectedReason);
      } else {
        expect(resolveEndgameHalfMovesLimit(material, rules.draw)).toBeNull();
        expect(
          resolveDrawReason(material, limitHalfMoves - 1, 0, rules.draw),
        ).toBeNull();
        expect(
          resolveDrawReason(material, limitHalfMoves, 0, rules.draw),
        ).toBe(expectedReason);
      }
    },
  );

  it.each(UKRAINIAN_NO_ENDGAME_LIMIT_CASES)(
    'does not apply the Ukrainian 15-move three-kings limit to $label',
    ({ material }) => {
      expect(
        resolveEndgameHalfMovesLimit(material, ukrainianRules.draw),
      ).toBeNull();
      expect(
        resolveDrawReason(material, 0, 30, ukrainianRules.draw),
      ).toBeNull();
    },
  );

  it('applies the Ukrainian 15-move endgame limit to three kings against one king but not mixed three-piece endings', () => {
    const threeKings = new BoardBuilder(ukrainianRules)
      .whiteKing(sq('a1'), sq('c1'), sq('e1'))
      .blackKing(sq('d8'))
      .endgameHalfMoves(30)
      .build();
    expect(threeKings.status()).toEqual({ kind: 'draw', reason: 'endgame-limit' });

    const kingAndTwoMen = new BoardBuilder(ukrainianRules)
      .whiteKing(sq('a1'))
      .whiteMan(sq('a3'), sq('c3'))
      .blackKing(sq('d8'))
      .endgameHalfMoves(30)
      .build();
    expect(kingAndTwoMen.status()).toEqual({ kind: 'ongoing' });

    const twoKingsAndMan = new BoardBuilder(ukrainianRules)
      .whiteKing(sq('a1'), sq('c1'))
      .whiteMan(sq('a3'))
      .blackKing(sq('d8'))
      .endgameHalfMoves(30)
      .build();
    expect(twoKingsAndMan.status()).toEqual({ kind: 'ongoing' });
  });

  it('distinguishes singleKingVsTwoOrFewerLimit from singleKingVsOneKingLimit under custom rules', () => {
    const baseEndgame = ukrainianRules.draw.endgame;
    if (baseEndgame === undefined) {
      throw new Error('Ukrainian rules must define endgame limits');
    }
    const customRules: Rules = {
      ...ukrainianRules,
      draw: {
        ...ukrainianRules.draw,
        endgame: {
          ...baseEndgame,
          singleKingVsOneKingLimit: 5,
          singleKingVsTwoOrFewerLimit: 7,
        },
      },
    };

    const oneVsTwoAt12 = new BoardBuilder(customRules)
      .whiteKing(sq('c7'))
      .blackKing(sq('f6'))
      .blackMan(sq('b4'))
      .turn('white')
      .endgameHalfMoves(12)
      .build();
    expect(oneVsTwoAt12.status()).toEqual({ kind: 'ongoing' });

    const oneVsTwoAt14 = new BoardBuilder(customRules)
      .whiteKing(sq('c7'))
      .blackKing(sq('f6'))
      .blackMan(sq('b4'))
      .turn('white')
      .endgameHalfMoves(14)
      .build();
    expect(oneVsTwoAt14.status()).toEqual({ kind: 'draw', reason: 'endgame-limit' });

    const oneVsOneAt10 = new BoardBuilder(customRules)
      .whiteKing(sq('c7'))
      .blackKing(sq('f6'))
      .turn('white')
      .endgameHalfMoves(10)
      .build();
    expect(oneVsOneAt10.status()).toEqual({ kind: 'draw', reason: 'endgame-limit' });
  });

  it('declares a draw in Ukrainian 1K vs 1K on the 10th half-move', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('c1'))
      .blackKing(sq('f8'))
      .endgameHalfMoves(9)
      .build();

    expect(pos.status()).toEqual({ kind: 'ongoing' });
    const after10thPly = pos.apply(parseMove('c1-d2', pos));
    expect(after10thPly.status()).toEqual({
      kind: 'draw',
      reason: 'endgame-limit',
    });
  });

  it('keeps Ukrainian 2K vs 1K ongoing at 9 half-moves and draws on the 10th', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('c1'), sq('e1'))
      .blackKing(sq('f8'))
      .endgameHalfMoves(9)
      .build();

    expect(pos.status()).toEqual({ kind: 'ongoing' });
    const after10thPly = pos.apply(parseMove('c1-d2', pos));
    expect(after10thPly.status()).toEqual({
      kind: 'draw',
      reason: 'endgame-limit',
    });
  });

  it('declares endgame draw for Ukrainian 1K+1M vs 1K after 5 moves each', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('c1'))
      .whiteMan(sq('a3'))
      .blackKing(sq('f8'))
      .endgameHalfMoves(9)
      .build();

    const after10thPly = pos.apply(parseMove('c1-d2', pos));
    expect(after10thPly.status()).toEqual({
      kind: 'draw',
      reason: 'endgame-limit',
    });
  });

  it('declares English 40-move draw on the 80th half-move', () => {
    const pos = new BoardBuilder(englishRules)
      .turn('white')
      .whiteKing(sq('c1'))
      .blackKing(sq('f8'))
      .kingMoveHalfMoves(79)
      .build();

    expect(pos.status()).toEqual({ kind: 'ongoing' });
    const after80th = pos.apply(parseMove('30-26', pos));
    expect(after80th.status()).toEqual({
      kind: 'draw',
      reason: 'king-moves-limit',
    });
  });

  it('declares International 25-move draw on the 50th half-move', () => {
    const pos = new BoardBuilder(internationalRules)
      .turn('white')
      .whiteKing(sqInt(46))
      .whiteMan(sqInt(47))
      .blackKing(sqInt(5))
      .blackMan(sqInt(4))
      .kingMoveHalfMoves(49)
      .build();

    expect(pos.status()).toEqual({ kind: 'ongoing' });
    const after50th = pos.apply(parseMove('46-41', pos));
    expect(after50th.status()).toEqual({
      kind: 'draw',
      reason: 'king-moves-limit',
    });
  });

  it('restarts the king-move clock after a man move', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('a1'))
      .whiteMan(sq('e3'))
      .blackKing(sq('h8'))
      .blackMan(sq('a7'))
      .kingMoveHalfMoves(29)
      .build();

    const afterManMove = pos.apply(parseMove('e3-f4', pos));
    expect(afterManMove.kingMoveHalfMoves).toBe(0);
    const afterKingMove = afterManMove.apply(parseMove('h8-g7', afterManMove));
    expect(afterKingMove.kingMoveHalfMoves).toBe(1);
    expect(afterKingMove.status()).toEqual({ kind: 'ongoing' });
  });

  it('restarts both clocks after a capture in Ukrainian draughts', () => {
    const capPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('c1'))
      .whiteMan(sq('a3'))
      .blackKing(sq('f8'))
      .blackMan(sq('b4'))
      .kingMoveHalfMoves(14)
      .endgameHalfMoves(8)
      .build();

    const afterCap = capPos.apply(parseMove('a3:c5', capPos));
    expect(afterCap.kingMoveHalfMoves).toBe(0);
    expect(afterCap.endgameHalfMoves).toBe(0);
  });

  it('restarts the endgame clock when a man promotes without capturing in an endgame', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .whiteKing(sq('c7'))
      .blackKing(sq('f6'))
      .blackMan(sq('b2'))
      .turn('black')
      .kingMoveHalfMoves(4)
      .endgameHalfMoves(4)
      .build();

    const promotion = pos.legalMoves().find((m) => m.promotes);
    if (promotion === undefined) {
      throw new Error('Expected a promoting move for black man on b2');
    }

    const afterPromo = pos.apply(promotion);
    expect(afterPromo.kingMoveHalfMoves).toBe(0);
    expect(afterPromo.endgameHalfMoves).toBe(0);
  });

  it('declares an International endgame draw when the 32nd half-move of 3 vs 1 is a capture', () => {
    const before = new BoardBuilder(internationalRules)
      .turn('black')
      .whiteKing(sqInt(17), sqInt(41), sqInt(45))
      .blackKing(sqInt(22))
      .endgameHalfMoves(31)
      .build();

    const after = before.apply(parseMove('22x11', before));
    expect(after.status()).toEqual({ kind: 'draw', reason: 'endgame-limit' });
    expect(after.legalMoves()).toHaveLength(0);
  });

  it('preserves remaining International 16-move budget across a late capture without premature draw on an early capture', () => {
    const lateCapture = new BoardBuilder(internationalRules)
      .turn('black')
      .whiteKing(sqInt(17), sqInt(41), sqInt(45))
      .blackKing(sqInt(22))
      .endgameHalfMoves(27)
      .build();
    const afterLate = lateCapture.apply(parseMove('22x11', lateCapture));
    expect(afterLate.status()).toEqual({ kind: 'ongoing' });
    expect(afterLate.endgameHalfMoves).toBe(6);

    const earlyCapture = new BoardBuilder(internationalRules)
      .turn('black')
      .whiteKing(sqInt(17), sqInt(41), sqInt(45))
      .blackKing(sqInt(22))
      .endgameHalfMoves(10)
      .build();
    const afterEarly = earlyCapture.apply(parseMove('22x11', earlyCapture));
    expect(afterEarly.status()).toEqual({ kind: 'ongoing' });
    expect(afterEarly.endgameHalfMoves).toBe(0);
  });

  it('gives precedence to a win when the last half-move of an International 16-move ending blocks the opponent', () => {
    const buildPos = (endgameHalfMoves: number) =>
      new BoardBuilder(internationalRules)
        .turn('white')
        .whiteKing(sqInt(10), sqInt(19), sqInt(46))
        .blackKing(sqInt(5))
        .endgameHalfMoves(endgameHalfMoves)
        .build();

    const before30 = buildPos(30);
    expect(before30.apply(parseMove('19-14', before30)).status()).toEqual({
      kind: 'win',
      winner: 'white',
    });

    const before31 = buildPos(31);
    expect(before31.apply(parseMove('19-14', before31)).status()).toEqual({
      kind: 'win',
      winner: 'white',
    });
  });

  it('gives precedence to a win when the 80th half-move in English draughts blocks the opponent', () => {
    const before = new BoardBuilder(englishRules)
      .turn('white')
      .whiteKing(sqEn(12), sqEn(11))
      .blackKing(sqEn(4))
      .kingMoveHalfMoves(79)
      .build();

    const after = before.apply(parseMove('12-8', before));
    expect(after.status()).toEqual({ kind: 'win', winner: 'white' });
    expect(after.legalMoves()).toHaveLength(0);
  });
});
