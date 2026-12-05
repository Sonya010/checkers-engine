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

describe('Performance benchmarks: Perft, throughput, search timing, and optimization effect', () => {
  it('matches published Perft node counts and naive reference generator for all three variants', () => {
    const enStart = createInitialPosition(englishRules);
    expect(perft(enStart, 1)).toBe(7);
    expect(perft(enStart, 2)).toBe(49);
    expect(perft(enStart, 3)).toBe(302);
    expect(perft(enStart, 4)).toBe(1469);
    expect(perft(enStart, 5)).toBe(7361);
    expect(naivePerft(enStart, 3)).toBe(302);

    const uaStart = createInitialPosition(ukrainianRules);
    expect(perft(uaStart, 1)).toBe(7);
    expect(perft(uaStart, 2)).toBe(49);
    expect(perft(uaStart, 3)).toBe(302);
    expect(perft(uaStart, 4)).toBe(1469);
    expect(perft(uaStart, 5)).toBe(7482);
    expect(naivePerft(uaStart, 3)).toBe(302);

    const intStart = createInitialPosition(internationalRules);
    expect(perft(intStart, 1)).toBe(9);
    expect(perft(intStart, 2)).toBe(81);
    expect(perft(intStart, 3)).toBe(658);
    expect(perft(intStart, 4)).toBe(4265);
    expect(perft(intStart, 5)).toBe(27117);
    expect(naivePerft(intStart, 3)).toBe(658);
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
