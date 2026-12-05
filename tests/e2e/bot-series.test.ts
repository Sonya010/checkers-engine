import { describe, expect, it } from 'vitest';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../src/rules/variants/index.js';
import { IterativeBot } from '../../src/search/iterative-bot.js';
import { MinimaxBot } from '../../src/search/minimax-bot.js';
import { RandomBot } from '../../src/search/random-bot.js';
import { runTournament } from '../../src/search/tournament.js';

describe('E2E bot tournament series across variants', () => {
  it('deeper MinimaxBot beats shallower MinimaxBot over a paired series in Ukrainian draughts', () => {
    const result = runTournament({
      rules: ukrainianRules,
      playerA: {
        name: 'minimax:3',
        createBot: () => new MinimaxBot({ depth: 3 }),
      },
      playerB: {
        name: 'minimax:1',
        createBot: () => new MinimaxBot({ depth: 1 }),
      },
      rounds: 2,
      seed: 77,
      openingRandomPlies: 4,
      maxPliesPerGame: 160,
    });

    expect(result.games).toHaveLength(4);
    expect(result.standings[0].points).toBeGreaterThan(
      result.standings[1].points,
    );
    expect(result.standings[0].points).toBeGreaterThanOrEqual(3);
  });

  it('MinimaxBot decisively defeats RandomBot in English draughts tournament series', () => {
    const result = runTournament({
      rules: englishRules,
      playerA: {
        name: 'minimax:2',
        createBot: () => new MinimaxBot({ depth: 2 }),
      },
      playerB: {
        name: 'random',
        createBot: (seed) => new RandomBot(seed),
      },
      rounds: 2,
      seed: 88,
      openingRandomPlies: 4,
      maxPliesPerGame: 160,
    });

    expect(result.games).toHaveLength(4);
    expect(result.standings[0].points).toBeGreaterThanOrEqual(3);
  });

  it('IterativeBot defeats RandomBot in International 10x10 draughts series', () => {
    const result = runTournament({
      rules: internationalRules,
      playerA: {
        name: 'iterative:maxDepth-2',
        createBot: () => new IterativeBot({ timeMs: 2000, maxDepth: 2 }),
      },
      playerB: {
        name: 'random',
        createBot: (seed) => new RandomBot(seed),
      },
      rounds: 2,
      seed: 99,
      openingRandomPlies: 4,
      maxPliesPerGame: 180,
    });

    expect(result.games).toHaveLength(4);
    expect(result.standings[0].points).toBeGreaterThanOrEqual(3);
  });
});
