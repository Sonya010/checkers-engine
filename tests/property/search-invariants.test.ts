import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  createCustomPosition,
  createInitialPosition,
  oppositeColor,
} from '../../src/rules/position.js';
import { getBoardSquares } from '../../src/rules/board.js';
import {
  Color,
  GameStatus,
  Move,
  Piece,
  Position,
  Rules,
  Square,
} from '../../src/rules/types.js';
import { englishRules } from '../../src/rules/variants/index.js';
import { evaluatePosition } from '../../src/search/evaluation.js';
import { IterativeBot } from '../../src/search/iterative-bot.js';
import { MinimaxBot } from '../../src/search/minimax-bot.js';
import {
  arbitraryKingRichPosition,
  rulesArbitrary,
} from '../helpers/generators.js';
import { plainMinimaxSearch } from '../helpers/plain-minimax.js';
import { rotatePosition180 } from '../helpers/symmetry.js';

class ReversedLegalMovesPosition implements Position {
  readonly rules: Rules;
  readonly turn: Color;
  readonly repetitionKey: bigint;
  readonly searchKey: bigint;
  readonly kingMoveHalfMoves: number;
  readonly endgameHalfMoves: number;

  constructor(private readonly inner: Position) {
    this.rules = inner.rules;
    this.turn = inner.turn;
    this.repetitionKey = inner.repetitionKey;
    this.searchKey = inner.searchKey;
    this.kingMoveHalfMoves = inner.kingMoveHalfMoves;
    this.endgameHalfMoves = inner.endgameHalfMoves;
  }

  searchKeyWithCap(cap: number): bigint {
    return this.inner.searchKeyWithCap(cap);
  }

  pieceAt(sq: Square): Piece | null {
    return this.inner.pieceAt(sq);
  }

  legalMoves(): readonly Move[] {
    return Object.freeze([...this.inner.legalMoves()].reverse());
  }

  apply(move: Move): Position {
    return new ReversedLegalMovesPosition(this.inner.apply(move));
  }

  status(): GameStatus {
    return this.inner.status();
  }
}

describe('Search and evaluation property-based invariants', () => {
  it('evaluates and searches rotated positions symmetrically across all three variants', () => {
    fc.assert(
      fc.property(arbitraryKingRichPosition(rulesArbitrary, 2, 10), (pos) => {
        const rotated = rotatePosition180(pos);
        expect(evaluatePosition(rotated, oppositeColor(pos.turn))).toBe(
          evaluatePosition(pos, pos.turn),
        );

        if (pos.status().kind === 'ongoing') {
          const scoreOrig = new MinimaxBot({ depth: 2 }).search(pos).score;
          const scoreRot = new MinimaxBot({ depth: 2 }).search(rotated).score;
          expect(scoreRot).toBe(scoreOrig);
        }
      }),
      { numRuns: 60, seed: 4001 },
    );
  });

  it('matches plainMinimaxSearch regardless of prior transposition table searches and near-limit draw clocks', () => {
    fc.assert(
      fc.property(
        arbitraryKingRichPosition(rulesArbitrary, 2, 7, true),
        fc.constantFrom(2, 3),
        (pos, depth) => {
          if (pos.status().kind !== 'ongoing') {
            return;
          }

          const squares = getBoardSquares(pos.rules.boardSize);
          const pieceMap = new Map<Square, Piece>();
          for (const sq of squares) {
            const p = pos.pieceAt(sq);
            if (p !== null) {
              pieceMap.set(sq, p);
            }
          }

          const zeroClockPos = createCustomPosition({
            rules: pos.rules,
            pieces: pieceMap,
            turn: pos.turn,
            kingMoveHalfMoves: 0,
            endgameHalfMoves: 0,
          });

          const reusedBot = new MinimaxBot({ depth });
          if (zeroClockPos.status().kind === 'ongoing') {
            reusedBot.search(zeroClockPos);
          }

          const reusedResult = reusedBot.search(pos);
          const freshResult = new MinimaxBot({ depth }).search(pos);
          const plainResult = plainMinimaxSearch(pos, depth);

          expect(reusedResult.score).toBe(plainResult.score);
          expect(freshResult.score).toBe(plainResult.score);

          const iterBot = new IterativeBot({ timeMs: 60000, maxDepth: depth });
          if (zeroClockPos.status().kind === 'ongoing') {
            iterBot.search(zeroClockPos);
          }
          const iterResult = iterBot.search(pos);
          expect(iterResult.depth).toBe(depth);
          expect(iterResult.score).toBe(plainResult.score);
        },
      ),
      { numRuns: 50, seed: 4002 },
    );
  });

  it('matches plainMinimaxSearch with quiescence search enabled on king-rich positions', () => {
    fc.assert(
      fc.property(arbitraryKingRichPosition(rulesArbitrary, 2, 7), (pos) => {
        if (pos.status().kind !== 'ongoing') {
          return;
        }
        const abQ = new MinimaxBot({ depth: 2, useQuiescence: true }).search(
          pos,
        );
        const plainQ = plainMinimaxSearch(pos, 2, undefined, true);
        expect(abQ.score).toBe(plainQ.score);
      }),
      { numRuns: 40, seed: 4003 },
    );
  });

  it('produces identical scores across multi-step deeper-then-shallower and deep clock-limit search histories', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: 0, max: 31 }), {
          minLength: 2,
          maxLength: 2,
        }),
        fc.constantFrom<Color>('white', 'black'),
        fc.tuple(
          fc.record({
            depth: fc.constantFrom(5, 6),
            clock: fc.oneof(fc.constant(0), fc.integer({ min: 70, max: 78 })),
          }),
          fc.record({
            depth: fc.constantFrom(3, 4),
            clock: fc.oneof(fc.constant(0), fc.integer({ min: 70, max: 78 })),
          }),
        ),
        ([sqWhite, sqBlack], turn, [step1, step2]) => {
          const buildPos = (kingMoveHalfMoves: number) =>
            createCustomPosition({
              rules: englishRules,
              pieces: new Map<Square, Piece>([
                [sqWhite, { color: 'white', kind: 'king' }],
                [sqBlack, { color: 'black', kind: 'king' }],
              ]),
              turn,
              kingMoveHalfMoves,
            });

          const bot = new MinimaxBot({ depth: step1.depth });
          for (const step of [step1, step2]) {
            const pos = buildPos(step.clock);
            if (pos.status().kind !== 'ongoing') {
              continue;
            }
            const usedScore = bot.search(pos, step.depth).score;
            const freshScore = new MinimaxBot({ depth: step.depth }).search(
              pos,
            ).score;
            expect(usedScore).toBe(freshScore);
          }
        },
      ),
      { numRuns: 25, seed: 4004 },
    );

    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: 0, max: 31 }), {
          minLength: 2,
          maxLength: 2,
        }),
        fc.constantFrom<Color>('white', 'black'),
        fc.constantFrom(20, 22),
        fc.integer({ min: 56, max: 62 }),
        ([sqWhite, sqBlack], turn, depth, nearClock) => {
          const buildPos = (kingMoveHalfMoves: number) =>
            createCustomPosition({
              rules: englishRules,
              pieces: new Map<Square, Piece>([
                [sqWhite, { color: 'white', kind: 'king' }],
                [sqBlack, { color: 'black', kind: 'king' }],
              ]),
              turn,
              kingMoveHalfMoves,
            });

          const zeroPos = buildPos(0);
          const nearPos = buildPos(nearClock);
          if (zeroPos.status().kind !== 'ongoing' || nearPos.status().kind !== 'ongoing') {
            return;
          }
          const bot = new MinimaxBot({ depth });
          bot.search(zeroPos, depth);
          const usedScore = bot.search(nearPos, depth).score;
          const freshScore = new MinimaxBot({ depth }).search(nearPos, depth).score;
          expect(usedScore).toBe(freshScore);
        },
      ),
      { numRuns: 6, seed: 4006 },
    );
  }, 15000);

  it('produces identical MinimaxBot scores regardless of legalMoves() ordering', () => {
    fc.assert(
      fc.property(arbitraryKingRichPosition(rulesArbitrary, 2, 8), (pos) => {
        if (pos.status().kind !== 'ongoing') {
          return;
        }
        const normalScore = new MinimaxBot({ depth: 3 }).search(pos).score;
        const reversedScore = new MinimaxBot({ depth: 3 }).search(
          new ReversedLegalMovesPosition(pos),
        ).score;
        expect(reversedScore).toBe(normalScore);
      }),
      { numRuns: 40, seed: 4005 },
    );

    const enStart = createInitialPosition(englishRules);
    expect(
      new MinimaxBot({ depth: 4 }).search(
        new ReversedLegalMovesPosition(enStart),
      ).score,
    ).toBe(new MinimaxBot({ depth: 4 }).search(enStart).score);
  });
});
