import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { createCustomPosition, oppositeColor } from '../../src/rules/position.js';
import { getBoardSquares } from '../../src/rules/board.js';
import { Piece, Square } from '../../src/rules/types.js';
import { evaluatePosition } from '../../src/search/evaluation.js';
import { IterativeBot } from '../../src/search/iterative-bot.js';
import { MinimaxBot } from '../../src/search/minimax-bot.js';
import {
  arbitraryKingRichPosition,
  rulesArbitrary,
} from '../helpers/generators.js';
import { plainMinimaxSearch } from '../helpers/plain-minimax.js';
import { rotatePosition180 } from '../helpers/symmetry.js';

describe('Search and evaluation property-based invariants (PP4)', () => {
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

  it('matches plainMinimaxSearch regardless of prior transposition table searches and near-limit draw clocks (PP4)', () => {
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
});
