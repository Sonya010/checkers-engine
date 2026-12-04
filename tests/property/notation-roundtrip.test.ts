import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatMove, parseMove } from '../../src/notation/move-notation.js';
import { formatPdn, gameToPdn } from '../../src/notation/pdn/formatter.js';
import { parsePdn } from '../../src/notation/pdn/parser.js';
import { Game } from '../../src/rules/game.js';
import { movesEqual } from '../../src/rules/move-generator.js';
import { RandomBot } from '../../src/search/random-bot.js';
import {
  arbitraryKingRichPosition,
  arbitraryPlayoutIndices,
  playRandomPlayout,
  rulesArbitrary,
} from '../helpers/generators.js';

describe('Notation and PDN round-trip properties (PP3)', () => {
  it('round-trips every legal move through formatMove and parseMove across all three variants', () => {
    fc.assert(
      fc.property(arbitraryKingRichPosition(rulesArbitrary, 2, 18), (pos) => {
        for (const move of pos.legalMoves()) {
          const text = formatMove(move, pos.rules);
          const reparsed = parseMove(text, pos);
          expect(movesEqual(reparsed, move)).toBe(true);
        }
      }),
      { numRuns: 150, seed: 3001 },
    );

    fc.assert(
      fc.property(rulesArbitrary, arbitraryPlayoutIndices(80), (rules, indices) => {
        const positions = playRandomPlayout(rules, indices);
        for (const pos of positions) {
          for (const move of pos.legalMoves()) {
            const text = formatMove(move, rules);
            const reparsed = parseMove(text, pos);
            expect(movesEqual(reparsed, move)).toBe(true);
          }
        }
      }),
      { numRuns: 20, seed: 3002 },
    );
  });

  it('round-trips generated valid PDN games with headers and comments through formatPdn and parsePdn', () => {
    const safeTextArb = fc
      .string({ minLength: 1, maxLength: 24 })
      .map((s) => s.replace(/[\r\n{}"]/g, '').trim())
      .filter((s) => s.length > 0);

    fc.assert(
      fc.property(
        rulesArbitrary,
        fc.integer({ min: 1, max: 5000 }),
        fc.integer({ min: 1, max: 20 }),
        safeTextArb,
        safeTextArb,
        (rules, seed, maxPlies, eventName, commentText) => {
          const game = new Game(rules);
          const bot = new RandomBot(seed);
          for (let i = 0; i < maxPlies && game.status().kind === 'ongoing'; i++) {
            game.play(bot.chooseMove(game.position));
          }

          const basePdn = gameToPdn(game, { Event: eventName });
          const movesWithComment = basePdn.moves.map((m, idx) =>
            idx === 0 ? { ...m, comment: commentText } : m,
          );
          const pdnGame = {
            ...basePdn,
            moves: movesWithComment,
          };

          const formatted = formatPdn(pdnGame);
          const reparsed = parsePdn(formatted);

          expect(reparsed.headers).toEqual(pdnGame.headers);
          expect(reparsed.result).toBe(pdnGame.result);
          expect(reparsed.moves.map((m) => m.text)).toEqual(
            pdnGame.moves.map((m) => m.text),
          );
          if (reparsed.moves.length > 0) {
            expect(reparsed.moves[0].comment).toBe(commentText);
          }
        },
      ),
      { numRuns: 60, seed: 3003 },
    );
  });
});
