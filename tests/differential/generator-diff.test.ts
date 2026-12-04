import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  ALL_VARIANTS,
  arbitraryKingRichPosition,
  arbitraryPlayoutIndices,
  playRandomPlayout,
  rulesArbitrary,
} from '../helpers/generators.js';
import {
  moveSignature,
  naiveGenerateLegalMoves,
} from '../helpers/naive-generator.js';

describe('Differential testing: fast MoveGenerator vs independent 2D naive generator (PP1)', () => {
  it('matches the naive 2D generator on crowded king-rich positions across all three variants', () => {
    fc.assert(
      fc.property(
        arbitraryKingRichPosition(rulesArbitrary, 2, 22, false),
        (pos) => {
          const fastSigs = pos.legalMoves().map(moveSignature).sort();
          const naiveSigs = naiveGenerateLegalMoves(pos).map(moveSignature).sort();
          expect(fastSigs).toEqual(naiveSigs);
        },
      ),
      { numRuns: 300, seed: 202601 },
    );
  });

  it('matches the naive 2D generator at every step of long random playouts for Ukrainian, English, and International rules', () => {
    for (const rules of ALL_VARIANTS) {
      fc.assert(
        fc.property(arbitraryPlayoutIndices(150), (indices) => {
          const positions = playRandomPlayout(rules, indices);
          for (let i = 0; i < positions.length; i++) {
            const pos = positions[i];
            if (pos.status().kind !== 'ongoing') {
              continue;
            }
            const fastSigs = pos.legalMoves().map(moveSignature).sort();
            const naiveSigs = naiveGenerateLegalMoves(pos)
              .map(moveSignature)
              .sort();
            expect(fastSigs).toEqual(naiveSigs);
          }
        }),
        { numRuns: 20, seed: 202602 },
      );
    }
  });
});
