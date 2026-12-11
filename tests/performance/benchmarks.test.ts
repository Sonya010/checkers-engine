import { describe, expect, it } from 'vitest';
import { parseMove } from '../../src/notation/move-notation.js';
import { createInitialPosition } from '../../src/rules/position.js';
import { Position } from '../../src/rules/types.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../src/rules/variants/index.js';
import { MinimaxBot } from '../../src/search/minimax-bot.js';
import { naiveGenerateLegalMoves } from '../helpers/naive-generator.js';
import { plainMinimaxSearch } from '../helpers/plain-minimax.js';

function perft(position: Position, depth: number): number {
  if (depth === 0) {
    return 1;
  }
  const moves = position.legalMoves();
  let total = 0;
  for (let i = 0; i < moves.length; i++) {
    total += perft(position.apply(moves[i]), depth - 1);
  }
  return total;
}

function naivePerft(position: Position, depth: number): number {
  if (depth === 0) {
    return 1;
  }
  const moves = naiveGenerateLegalMoves(position);
  let total = 0;
  for (let i = 0; i < moves.length; i++) {
    total += naivePerft(position.apply(moves[i]), depth - 1);
  }
  return total;
}

const PUBLISHED_PERFT_REFERENCES = {
  source: 'Cross-verified against pydraughts 0.6.7 (english, russian/ukrainian 8x8, standard 10x10)',
  english: [7, 49, 302, 1469, 7361],
  ukrainian: [7, 49, 302, 1469, 7482],
  international: [9, 81, 658, 4265, 27117],
} as const;

describe('Performance benchmarks: Perft, throughput, search timing, and optimization effect', () => {
  it(`matches published Perft counts (${PUBLISHED_PERFT_REFERENCES.source}) and naive generator`, () => {
    const enStart = createInitialPosition(englishRules);
    PUBLISHED_PERFT_REFERENCES.english.forEach((expected, idx) => {
      expect(perft(enStart, idx + 1)).toBe(expected);
    });
    expect(naivePerft(enStart, 3)).toBe(PUBLISHED_PERFT_REFERENCES.english[2]);

    const uaStart = createInitialPosition(ukrainianRules);
    PUBLISHED_PERFT_REFERENCES.ukrainian.forEach((expected, idx) => {
      expect(perft(uaStart, idx + 1)).toBe(expected);
    });
    expect(naivePerft(uaStart, 3)).toBe(PUBLISHED_PERFT_REFERENCES.ukrainian[2]);

    const intStart = createInitialPosition(internationalRules);
    PUBLISHED_PERFT_REFERENCES.international.forEach((expected, idx) => {
      expect(perft(intStart, idx + 1)).toBe(expected);
    });
    expect(naivePerft(intStart, 3)).toBe(
      PUBLISHED_PERFT_REFERENCES.international[2],
    );
  });

  it('achieves high legalMoves + apply throughput separately for 8x8 and 10x10 boards', () => {
    const uaStart = createInitialPosition(ukrainianRules);
    const t0 = performance.now();
    const uaNodes = perft(uaStart, 5);
    const uaElapsedSec = Math.max(0.001, (performance.now() - t0) / 1000);
    const uaThroughput = uaNodes / uaElapsedSec;
    expect(uaThroughput).toBeGreaterThan(2000);

    const intStart = createInitialPosition(internationalRules);
    const t1 = performance.now();
    const intNodes = perft(intStart, 4);
    const intElapsedSec = Math.max(0.001, (performance.now() - t1) / 1000);
    const intThroughput = intNodes / intElapsedSec;
    expect(intThroughput).toBeGreaterThan(2000);
  });

  it('completes MinimaxBot fixed-depth searches on depths 2 through 6 within time bounds', () => {
    const start = createInitialPosition(ukrainianRules);
    let previousNodes = 0;

    for (const depth of [2, 3, 4, 5, 6]) {
      const bot = new MinimaxBot({ depth });
      const result = bot.search(start);
      expect(result.depth).toBe(depth);
      expect(result.stats.nodesVisited).toBeGreaterThan(previousNodes);
      expect(result.stats.elapsedMs).toBeLessThan(5000);
      previousNodes = result.stats.nodesVisited;
    }
  });

  it('demonstrates clear node reduction from move ordering and transposition table with identical scores', () => {
    const uaStart = createInitialPosition(ukrainianRules);
    const enStart = createInitialPosition(englishRules);

    for (const pos of [uaStart, enStart]) {
      const optimized = new MinimaxBot({
        depth: 6,
        useMoveOrdering: true,
        useTranspositionTable: true,
      }).search(pos);

      const unoptimized = new MinimaxBot({
        depth: 6,
        useMoveOrdering: false,
        useTranspositionTable: false,
      }).search(pos);

      expect(optimized.score).toBe(unoptimized.score);
      expect(optimized.stats.nodesVisited).toBeLessThan(
        unoptimized.stats.nodesVisited,
      );
      expect(optimized.stats.ttHits).toBeGreaterThan(0);
    }

    let midgame = createInitialPosition(ukrainianRules);
    for (const text of ['c3-d4', 'b6-a5', 'e3-f4', 'f6-e5']) {
      midgame = midgame.apply(parseMove(text, midgame));
    }

    const abMid = new MinimaxBot({
      depth: 5,
      useMoveOrdering: true,
      useTranspositionTable: true,
    }).search(midgame);
    const plainMid = plainMinimaxSearch(midgame, 5);

    expect(abMid.score).toBe(plainMid.score);
    expect(abMid.stats.nodesVisited).toBeLessThan(plainMid.stats.nodesVisited);
  });
});
