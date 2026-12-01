import { describe, expect, it } from 'vitest';
import { formatMove } from '../../../src/notation/move-notation.js';
import { BoardBuilder } from '../../../src/rules/board-builder.js';
import { createInitialPosition } from '../../../src/rules/position.js';
import { internationalRules } from '../../../src/rules/variants/index.js';
import { sqInt } from '../../helpers/sq.js';

describe('International 10x10 draughts rules (FMJD)', () => {
  it('initializes 20 white and 20 black men with 9 legal opening moves for white', () => {
    const pos = createInitialPosition(internationalRules);
    expect(pos.turn).toBe('white');
    for (let n = 1; n <= 20; n++) {
      expect(pos.pieceAt(sqInt(n))).toEqual({ color: 'black', kind: 'man' });
    }
    for (let n = 21; n <= 30; n++) {
      expect(pos.pieceAt(sqInt(n))).toBeNull();
    }
    for (let n = 31; n <= 50; n++) {
      expect(pos.pieceAt(sqInt(n))).toEqual({ color: 'white', kind: 'man' });
    }
    expect(pos.legalMoves()).toHaveLength(9);
  });

  it('enforces maximum capture choice over shorter capture chains', () => {
    const pos = new BoardBuilder(internationalRules)
      .turn('white')
      .whiteMan(sqInt(32), sqInt(45))
      .blackMan(sqInt(28), sqInt(19), sqInt(40))
      .build();

    const formatted = pos
      .legalMoves()
      .map((m) => formatMove(m, internationalRules));
    expect(formatted).toEqual(['32x23x14']);
  });

  it('keeps all capture sequences that tie for the maximum number of captured pieces regardless of king vs man', () => {
    const pos = new BoardBuilder(internationalRules)
      .turn('white')
      .whiteMan(sqInt(32), sqInt(35))
      .blackKing(sqInt(28))
      .blackMan(sqInt(30))
      .build();

    const formatted = pos
      .legalMoves()
      .map((m) => formatMove(m, internationalRules))
      .sort();
    expect(formatted).toEqual(['32x23', '35x24']);
  });

  it('keeps a man uncrowned when passing through the king row mid-capture and continuing as a man', () => {
    const pos = new BoardBuilder(internationalRules)
      .turn('white')
      .whiteMan(sqInt(12))
      .blackMan(sqInt(8), sqInt(9))
      .build();

    const moves = pos.legalMoves();
    expect(moves).toHaveLength(1);
    expect(formatMove(moves[0], internationalRules)).toBe('12x3x14');
    expect(moves[0].promotes).toBe(false);
    const next = pos.apply(moves[0]);
    expect(next.pieceAt(sqInt(14))).toEqual({ color: 'white', kind: 'man' });
  });

  it('crowns a man when its capture terminates on the king row in International rules', () => {
    const pos = new BoardBuilder(internationalRules)
      .turn('white')
      .whiteMan(sqInt(12))
      .blackMan(sqInt(8))
      .build();

    const moves = pos.legalMoves();
    expect(moves).toHaveLength(1);
    expect(formatMove(moves[0], internationalRules)).toBe('12x3');
    expect(moves[0].promotes).toBe(true);
    const next = pos.apply(moves[0]);
    expect(next.pieceAt(sqInt(3))).toEqual({ color: 'white', kind: 'king' });
  });

  it('forces a 10x10 flying king to choose the longest capture continuation', () => {
    const pos = new BoardBuilder(internationalRules)
      .turn('white')
      .whiteKing(sqInt(46))
      .blackMan(sqInt(37), sqInt(24), sqInt(25))
      .build();

    const formatted = pos
      .legalMoves()
      .map((m) => formatMove(m, internationalRules))
      .sort();
    expect(formatted).toEqual(['46x19x30', '46x19x35']);
    expect(pos.legalMoves().every((m) => m.captured.length === 2)).toBe(true);
  });
});
