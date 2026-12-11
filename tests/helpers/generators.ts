import fc from 'fast-check';
import { getBoardGeometry } from '../../src/rules/board.js';
import { createCustomPosition, createInitialPosition } from '../../src/rules/position.js';
import { Color, Piece, Position, Rules, Square } from '../../src/rules/types.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../src/rules/variants/index.js';

export const ALL_VARIANTS: readonly Rules[] = [
  ukrainianRules,
  englishRules,
  internationalRules,
];

export const rulesArbitrary: fc.Arbitrary<Rules> = fc.constantFrom(
  ukrainianRules,
  englishRules,
  internationalRules,
);

export function arbitraryKingRichPosition(
  rulesArb: fc.Arbitrary<Rules> = rulesArbitrary,
  minPieces: number = 2,
  maxPieces: number = 20,
  includeNearLimitClocks: boolean = false,
): fc.Arbitrary<Position> {
  return rulesArb.chain((rules) => {
    const geo = getBoardGeometry(rules.boardSize);
    const maxSq = geo.squareCount - 1;
    const kingLimit = rules.draw.kingMovesWithoutCaptureLimit * 2;

    const clockArb = includeNearLimitClocks
      ? fc.oneof(
          fc.constant(0),
          fc.integer({ min: Math.max(0, kingLimit - 4), max: kingLimit - 1 }),
        )
      : fc.constant(0);

    const endgameClockArb = includeNearLimitClocks
      ? fc.oneof(fc.constant(0), fc.integer({ min: 7, max: 9 }))
      : fc.constant(0);

    return fc
      .record({
        turn: fc.constantFrom<Color>('white', 'black'),
        kingMoveHalfMoves: clockArb,
        endgameHalfMoves: endgameClockArb,
        entries: fc.uniqueArray(
          fc.record({
            sq: fc.integer({ min: 0, max: maxSq }),
            color: fc.constantFrom<Color>('white', 'black'),
            kingRoll: fc.integer({ min: 0, max: 9 }),
          }),
          {
            minLength: minPieces,
            maxLength: maxPieces,
            size: 'max',
            selector: (entry) => entry.sq,
          },
        ),
      })
      .map(({ turn, kingMoveHalfMoves, endgameHalfMoves, entries }) => {
        const pieceMap = new Map<Square, Piece>();
        for (const entry of entries) {
          const wantsKing = entry.kingRoll < 4;
          const isPromo = geo.isPromotionSquare(entry.sq, entry.color);
          pieceMap.set(entry.sq, {
            color: entry.color,
            kind: wantsKing || isPromo ? 'king' : 'man',
          });
        }
        return createCustomPosition({
          rules,
          pieces: pieceMap,
          turn,
          kingMoveHalfMoves,
          endgameHalfMoves,
        });
      });
  });
}

export function playRandomPlayoutFrom(
  startPosition: Position,
  indices: readonly number[],
): Position[] {
  const positions: Position[] = [];
  let pos = startPosition;
  positions.push(pos);

  for (let i = 0; i < indices.length; i++) {
    const legal = pos.legalMoves();
    if (legal.length === 0) {
      break;
    }
    const move = legal[indices[i] % legal.length];
    pos = pos.apply(move);
    positions.push(pos);
  }

  return positions;
}

export function playRandomPlayout(
  rules: Rules,
  indices: readonly number[],
): Position[] {
  return playRandomPlayoutFrom(createInitialPosition(rules), indices);
}

export function arbitraryPlayoutIndices(
  length: number = 120,
): fc.Arbitrary<number[]> {
  return fc.array(fc.nat(100), {
    minLength: length,
    maxLength: length,
  });
}
