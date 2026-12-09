import { beforeEach, describe, expect, it } from 'vitest';
import {
  DIR_NE,
  DIR_NW,
  DIR_SE,
  DIR_SW,
  getBoardGeometry,
  getBoardSquares,
  getSquareCoords,
  resetBoardGeometryCache,
  squareFromCoords,
} from '../../../src/rules/board.js';
import { Piece } from '../../../src/rules/types.js';
import {
  clockDistanceBucket,
  computePositionKey,
  computeSearchKey,
  defaultZobristTable,
  SEARCH_CLOCK_CAP,
} from '../../../src/rules/zobrist.js';

describe('Board geometry and Zobrist hashing', () => {
  beforeEach(() => {
    resetBoardGeometryCache();
  });

  it('initializes 32 dark squares with odd row+col sum on 8x8 board', () => {
    const geo = getBoardGeometry(8);
    expect(geo.squareCount).toBe(32);
    expect(geo.piecesPerPlayer).toBe(12);
    expect(getBoardSquares(8)).toHaveLength(32);

    for (let sq = 0; sq < 32; sq++) {
      const { row, col } = getSquareCoords(sq, 8);
      expect((row + col) % 2).toBe(1);
      expect(squareFromCoords(row, col, 8)).toBe(sq);
    }
  });

  it('initializes 50 dark squares with 20 pieces per player on 10x10 board', () => {
    const geo = getBoardGeometry(10);
    expect(geo.squareCount).toBe(50);
    expect(geo.piecesPerPlayer).toBe(20);
    expect(getBoardSquares(10)).toHaveLength(50);
    expect(squareFromCoords(0, 0, 10)).toBeNull();
    expect(squareFromCoords(0, 1, 10)).toBe(0);
    expect(squareFromCoords(9, 8, 10)).toBe(49);
  });

  it('returns null for out-of-bounds neighbors and coordinates', () => {
    const geo = getBoardGeometry(8);
    expect(geo.neighbors[0][DIR_NW]).toBeNull();
    expect(geo.neighbors[0][DIR_NE]).toBeNull();
    expect(geo.neighbors[3][DIR_NE]).toBeNull();
    expect(geo.neighbors[3][DIR_SE]).toBeNull();
    expect(geo.neighbors[28][DIR_NW]).toBeNull();
    expect(geo.neighbors[28][DIR_SW]).toBeNull();
    expect(geo.neighbors[31][DIR_SW]).toBeNull();
    expect(geo.neighbors[31][DIR_SE]).toBeNull();
    expect(squareFromCoords(-1, 0, 8)).toBeNull();
    expect(squareFromCoords(8, 0, 8)).toBeNull();
    expect(squareFromCoords(0, -1, 8)).toBeNull();
    expect(squareFromCoords(0, 8, 8)).toBeNull();
    expect(squareFromCoords(0.5, 1, 8)).toBeNull();
    expect(squareFromCoords(1, 0.5, 8)).toBeNull();
    expect(squareFromCoords(Number.NaN, 1, 8)).toBeNull();
    expect(squareFromCoords(1, Number.POSITIVE_INFINITY, 8)).toBeNull();
    expect(() => getSquareCoords(-1, 8)).toThrow(RangeError);
    expect(() => getSquareCoords(32, 8)).toThrow(RangeError);
    expect(() => getSquareCoords(1.5, 8)).toThrow(RangeError);
  });

  it('computes accurate diagonal neighbors and rays for central squares', () => {
    const geo = getBoardGeometry(8);
    const d4 = geo.squareFromCoords(4, 3);
    expect(d4).toBe(17);
    if (d4 === null) {
      throw new Error('Expected dark square at (4, 3)');
    }

    expect(geo.neighbors[d4][DIR_NW]).toBe(geo.squareFromCoords(3, 2));
    expect(geo.neighbors[d4][DIR_NE]).toBe(geo.squareFromCoords(3, 4));
    expect(geo.neighbors[d4][DIR_SW]).toBe(geo.squareFromCoords(5, 2));
    expect(geo.neighbors[d4][DIR_SE]).toBe(geo.squareFromCoords(5, 4));

    expect(geo.rays[d4][DIR_NE]).toEqual([
      geo.squareFromCoords(3, 4),
      geo.squareFromCoords(2, 5),
      geo.squareFromCoords(1, 6),
      geo.squareFromCoords(0, 7),
    ]);
  });

  it('identifies exact promotion row boundaries for white and black', () => {
    const geo = getBoardGeometry(8);
    for (let sq = 0; sq < 4; sq++) {
      expect(geo.isPromotionSquare(sq, 'white')).toBe(true);
      expect(geo.isPromotionSquare(sq, 'black')).toBe(false);
    }
    for (let sq = 4; sq < 28; sq++) {
      expect(geo.isPromotionSquare(sq, 'white')).toBe(false);
      expect(geo.isPromotionSquare(sq, 'black')).toBe(false);
    }
    for (let sq = 28; sq < 32; sq++) {
      expect(geo.isPromotionSquare(sq, 'black')).toBe(true);
      expect(geo.isPromotionSquare(sq, 'white')).toBe(false);
    }
  });

  it('produces distinct Zobrist keys for turn, piece kind, piece colour, and clock distances', () => {
    const emptyPieces: (Piece | null)[] = Array.from(
      { length: 32 },
      () => null,
    );
    const keyWhite = computePositionKey(emptyPieces, 'white', defaultZobristTable);
    const keyBlack = computePositionKey(emptyPieces, 'black', defaultZobristTable);
    expect(keyWhite).not.toBe(keyBlack);

    const withWhiteMan: (Piece | null)[] = [...emptyPieces];
    withWhiteMan[10] = { color: 'white', kind: 'man' };
    const withWhiteKing: (Piece | null)[] = [...emptyPieces];
    withWhiteKing[10] = { color: 'white', kind: 'king' };
    const withBlackMan: (Piece | null)[] = [...emptyPieces];
    withBlackMan[10] = { color: 'black', kind: 'man' };
    const withBlackKing: (Piece | null)[] = [...emptyPieces];
    withBlackKing[10] = { color: 'black', kind: 'king' };

    const keys = new Set([
      computePositionKey(withWhiteMan, 'white'),
      computePositionKey(withWhiteKing, 'white'),
      computePositionKey(withBlackMan, 'white'),
      computePositionKey(withBlackKing, 'white'),
    ]);
    expect(keys.size).toBe(4);

    expect(clockDistanceBucket(null)).toBe(-1);
    expect(clockDistanceBucket(0)).toBe(0);
    expect(clockDistanceBucket(-2)).toBe(0);
    expect(clockDistanceBucket(SEARCH_CLOCK_CAP + 10)).toBe(SEARCH_CLOCK_CAP);
    expect(clockDistanceBucket(25, 30)).toBe(25);
    expect(clockDistanceBucket(35, 30)).toBe(30);

    const searchNear = computeSearchKey(keyWhite, 1, null);
    const searchFar = computeSearchKey(keyWhite, 30, null);
    const searchEndgame = computeSearchKey(keyWhite, 30, 2);
    expect(searchNear).not.toBe(searchFar);
    expect(searchFar).not.toBe(searchEndgame);
  });
});
