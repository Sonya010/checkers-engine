import { describe, expect, it } from 'vitest';
import { formatMove } from '../../../src/notation/move-notation.js';
import { BoardBuilder } from '../../../src/rules/board-builder.js';
import { createInitialPosition } from '../../../src/rules/position.js';
import { englishRules, ukrainianRules } from '../../../src/rules/variants/index.js';
import { sq } from '../../helpers/sq.js';

describe('MoveGenerator quiet moves', () => {
  it('generates 7 opening quiet moves for white in Ukrainian draughts', () => {
    const uaPos = createInitialPosition(ukrainianRules);
    expect(uaPos.turn).toBe('white');
    const uaMoves = uaPos.legalMoves();
    expect(uaMoves).toHaveLength(7);
    expect(uaMoves.every((m) => m.captured.length === 0)).toBe(true);
  });

  it('generates 7 opening quiet moves for black in English draughts', () => {
    const enPos = createInitialPosition(englishRules);
    expect(enPos.turn).toBe('black');
    const enMoves = enPos.legalMoves();
    expect(enMoves).toHaveLength(7);
    expect(enMoves.every((m) => m.captured.length === 0)).toBe(true);
  });

  it('blocks quiet moves when an adjacent square is occupied by a friendly piece', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('b4'))
      .blackMan(sq('h8'))
      .build();

    const movesFromC3 = pos
      .legalMoves()
      .filter((m) => m.from === sq('c3'))
      .map((m) => formatMove(m, ukrainianRules));
    expect(movesFromC3).toEqual(['c3-d4']);
  });

  it('blocks quiet moves when an adjacent square holds an uncapturable enemy piece', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'))
      .blackMan(sq('d4'), sq('e5'))
      .build();

    const movesFromC3 = pos
      .legalMoves()
      .filter((m) => m.from === sq('c3'))
      .map((m) => formatMove(m, ukrainianRules));
    expect(movesFromC3).toEqual(['c3-b4']);
  });

  it('generates long diagonal slides for flying kings and stops before blocking pieces', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .whiteMan(sq('f6'))
      .blackMan(sq('h8'))
      .build();

    const kingMoves = pos
      .legalMoves()
      .filter((m) => m.from === sq('d4'))
      .map((m) => formatMove(m, ukrainianRules))
      .sort();

    expect(kingMoves).toEqual([
      'd4-a1',
      'd4-a7',
      'd4-b2',
      'd4-b6',
      'd4-c3',
      'd4-c5',
      'd4-e3',
      'd4-e5',
      'd4-f2',
      'd4-g1',
    ]);
    expect(kingMoves).not.toContain('d4-g7');
  });

  it('restricts English king quiet moves to one diagonal step without re-promoting', () => {
    const pos = new BoardBuilder(englishRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .blackMan(sq('h8'))
      .build();

    const kingMoves = pos.legalMoves().filter((m) => m.from === sq('d4'));
    const destinations = kingMoves.map((m) => m.path[0]).sort((a, b) => a - b);
    expect(destinations).toEqual([sq('c5'), sq('e5'), sq('c3'), sq('e3')]);
    expect(kingMoves.every((m) => m.promotes === false)).toBe(true);
  });

  it('crowns a man that reaches the promotion row with a quiet move', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c7'))
      .blackMan(sq('a5'))
      .build();

    const promoMoves = pos.legalMoves();
    expect(promoMoves).toHaveLength(2);
    expect(promoMoves.every((m) => m.promotes === true)).toBe(true);
    const next = pos.apply(promoMoves[0]);
    expect(next.pieceAt(promoMoves[0].path[0])).toEqual({
      color: 'white',
      kind: 'king',
    });
  });
});
