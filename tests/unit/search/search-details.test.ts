import { describe, expect, it } from 'vitest';
import { BoardBuilder } from '../../../src/rules/board-builder.js';
import { movesEqual } from '../../../src/rules/move-generator.js';
import { createInitialPosition } from '../../../src/rules/position.js';
import { Move } from '../../../src/rules/types.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../../src/rules/variants/index.js';
import { NoLegalMoveError } from '../../../src/search/errors.js';
import {
  createEvaluationWeights,
  DEFAULT_EVALUATION_WEIGHTS,
  DRAW_SCORE,
  evaluatePosition,
  WIN_SCORE,
} from '../../../src/search/evaluation.js';
import { IterativeBot } from '../../../src/search/iterative-bot.js';
import {
  MinimaxBot,
  SearchAbortControl,
  searchFixedDepth,
} from '../../../src/search/minimax-bot.js';
import {
  orderMoves,
  scoreMoveForOrdering,
} from '../../../src/search/move-ordering.js';
import { quiescenceSearch } from '../../../src/search/quiescence.js';
import {
  DeterministicPrng,
  RandomBot,
} from '../../../src/search/random-bot.js';
import {
  generateOpeningPosition,
  runTournament,
} from '../../../src/search/tournament.js';
import { TranspositionTable } from '../../../src/search/transposition-table.js';
import {
  DEFAULT_QUIESCENCE_MAX_DEPTH,
  DEFAULT_SEARCH_DEPTH,
  SearchCounters,
} from '../../../src/search/types.js';
import { plainMinimaxSearch } from '../../helpers/plain-minimax.js';
import { sq, sqInt } from '../../helpers/sq.js';

function emptyStats(): SearchCounters {
  return {
    nodesVisited: 0,
    quiescenceNodes: 0,
    cutoffs: 0,
    ttHits: 0,
    ttStores: 0,
    elapsedMs: 0,
  };
}

const ZERO_WEIGHTS = createEvaluationWeights({
  manValue: 0,
  kingValue: 0,
  advancementWeight: 0,
  centerWeight: 0,
  backRankWeight: 0,
  edgePenalty: 0,
  mainDiagonalKingBonus: 0,
  mobilityWeight: 0,
  supportWeight: 0,
  tempoBonus: 0,
});

describe('Evaluation weights and positional features', () => {
  it('returns frozen default weights when omitted and applies every override field', () => {
    expect(createEvaluationWeights()).toBe(DEFAULT_EVALUATION_WEIGHTS);
    const full = createEvaluationWeights({
      manValue: 111,
      kingValue: 333,
      advancementWeight: 5,
      centerWeight: 10,
      backRankWeight: 12,
      edgePenalty: 6,
      mainDiagonalKingBonus: 15,
      mobilityWeight: 3,
      supportWeight: 7,
      tempoBonus: 4,
    });
    expect(Object.isFrozen(full)).toBe(true);
    expect(full.manValue).toBe(111);
    expect(full.kingValue).toBe(333);
    expect(full.edgePenalty).toBe(6);
    expect(full.tempoBonus).toBe(4);
  });

  it('awards tempo bonus to the side to move and flips sign with perspective', () => {
    const whiteTurn = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c1'), sq('a3'), sq('d4'))
      .blackMan(sq('f8'), sq('h6'), sq('e5'))
      .build();
    expect(evaluatePosition(whiteTurn)).toBe(DEFAULT_EVALUATION_WEIGHTS.tempoBonus);
    expect(evaluatePosition(whiteTurn, 'black')).toBe(
      -DEFAULT_EVALUATION_WEIGHTS.tempoBonus,
    );

    const blackTurn = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('c1'), sq('a3'), sq('d4'))
      .blackMan(sq('f8'), sq('h6'), sq('e5'))
      .build();
    expect(evaluatePosition(blackTurn, 'white')).toBe(
      -DEFAULT_EVALUATION_WEIGHTS.tempoBonus,
    );
    expect(evaluatePosition(blackTurn, 'black')).toBe(
      DEFAULT_EVALUATION_WEIGHTS.tempoBonus,
    );
  });

  it('scores center control tiers and edge penalty on men', () => {
    const centerOnly = createEvaluationWeights({
      ...ZERO_WEIGHTS,
      centerWeight: 8,
    });
    const cornerVsSemiCenter = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('a3'))
      .blackMan(sq('h8'))
      .build();
    expect(evaluatePosition(cornerVsSemiCenter, 'white', centerOnly)).toBe(4);

    const fullCenterVsSemi = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('d4'))
      .blackMan(sq('h6'))
      .build();
    expect(evaluatePosition(fullCenterVsSemi, 'white', centerOnly)).toBe(4);

    const centerVsEdge = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'))
      .blackMan(sq('h6'))
      .build();
    const zeroTempo = createEvaluationWeights({ tempoBonus: 0 });
    expect(evaluatePosition(centerVsEdge, 'white', zeroTempo)).toBe(
      8 + 4 - (4 - 4 + 2),
    );
  });

  it('scores friendly man support only from behind and ignores enemy pieces behind', () => {
    const supportOnly = createEvaluationWeights({
      ...ZERO_WEIGHTS,
      supportWeight: 5,
    });
    const oneSupporterVsNone = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('b2'))
      .blackMan(sq('f6'), sq('b8'))
      .build();
    expect(evaluatePosition(oneSupporterVsNone, 'white', supportOnly)).toBe(5);

    const enemyBehind = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('d4'))
      .blackMan(sq('c3'))
      .build();
    expect(evaluatePosition(enemyBehind, 'white', supportOnly)).toBe(0);

    const friendInFrontNotBehind = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('d4'), sq('e5'))
      .blackMan(sq('h6'))
      .build();
    expect(evaluatePosition(friendInFrontNotBehind, 'white', supportOnly)).toBe(5);
  });

  it('scores man mobility and king mobility from open diagonal neighbors', () => {
    const mobilityOnly = createEvaluationWeights({
      ...ZERO_WEIGHTS,
      mobilityWeight: 2,
    });
    const blockedMan = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('d4'), sq('c5'), sq('e5'))
      .blackMan(sq('b6'), sq('d6'), sq('f6'))
      .build();
    expect(evaluatePosition(blockedMan, 'white', mobilityOnly)).toBe(-4);

    const centerVsCornerKing = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .blackKing(sq('h8'))
      .build();
    expect(evaluatePosition(centerVsCornerKing, 'white', mobilityOnly)).toBe(6);

    const blockedKing = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .whiteMan(sq('c3'), sq('e3'), sq('c5'), sq('e5'))
      .blackKing(sq('d8'))
      .build();
    const unblockedKing = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .whiteMan(sq('a1'), sq('c1'), sq('e1'), sq('g1'))
      .blackKing(sq('d8'))
      .build();
    expect(
      evaluatePosition(unblockedKing, 'white', mobilityOnly),
    ).toBeGreaterThan(evaluatePosition(blockedKing, 'white', mobilityOnly));

    const edgeManVsInteriorMan = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('a3'))
      .blackMan(sq('d6'))
      .build();
    expect(evaluatePosition(edgeManVsInteriorMan, 'white', mobilityOnly)).toBe(
      -2,
    );

    const cornerKingVsInteriorKing = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('a1'))
      .blackKing(sq('d6'))
      .build();
    expect(
      evaluatePosition(cornerKingVsInteriorKing, 'white', mobilityOnly),
    ).toBe(-6);
  });

  it('awards the main-diagonal king bonus on both 8x8 and 10x10 boards', () => {
    const zeroTempo = createEvaluationWeights({ tempoBonus: 0 });
    const kingMainDiag8 = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .blackKing(sq('c5'))
      .build();
    expect(evaluatePosition(kingMainDiag8, 'white', zeroTempo)).toBe(12);

    const kingMainDiag10 = new BoardBuilder(internationalRules)
      .turn('white')
      .whiteKing(sqInt(28))
      .blackKing(sqInt(27))
      .build();
    expect(evaluatePosition(kingMainDiag10, 'white', zeroTempo)).toBe(12);

    const intlStart = createInitialPosition(internationalRules);
    expect(evaluatePosition(intlStart, 'white')).toBe(
      DEFAULT_EVALUATION_WEIGHTS.tempoBonus,
    );
  });
});

describe('Move ordering priorities', () => {
  it('assigns exact ordering scores for ttBestMove, captures, promotions, advancement, and center', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('b6'), sq('c3'), sq('a3'))
      .blackMan(sq('h6'))
      .build();

    const quietEdge: Move = { from: sq('a3'), path: [sq('b4')], captured: [], promotes: false };
    const quietCenter: Move = { from: sq('c3'), path: [sq('d4')], captured: [], promotes: false };
    const quietPromo: Move = { from: sq('b6'), path: [sq('a7')], captured: [], promotes: true };
    const singleCapture: Move = { from: sq('c3'), path: [sq('e5')], captured: [sq('d4')], promotes: false };
    const doubleCapture: Move = { from: sq('c3'), path: [sq('e5'), sq('c7')], captured: [sq('d4'), sq('d6')], promotes: false };

    expect(scoreMoveForOrdering(quietEdge, pos, quietEdge)).toBe(100000);
    expect(scoreMoveForOrdering(quietEdge, pos)).toBe(55);
    expect(scoreMoveForOrdering(quietCenter, pos)).toBe(65);
    expect(scoreMoveForOrdering(quietPromo, pos)).toBe(5070);
    expect(scoreMoveForOrdering(singleCapture, pos)).toBe(11075);
    expect(scoreMoveForOrdering(doubleCapture, pos)).toBe(12080);

    expect(
      orderMoves(
        [quietEdge, quietCenter, quietPromo, singleCapture, doubleCapture],
        pos,
        quietEdge,
      ),
    ).toEqual([quietEdge, doubleCapture, singleCapture, quietPromo, quietCenter]);
  });

  it('handles empty, singleton, black advancement, and stable tie ordering', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('e3'))
      .blackMan(sq('h6'))
      .build();
    const tieA: Move = { from: sq('c3'), path: [sq('d4')], captured: [], promotes: false };
    const tieB: Move = { from: sq('e3'), path: [sq('d4')], captured: [], promotes: false };

    expect(orderMoves([], pos)).toEqual([]);
    expect(orderMoves([tieA], pos)).toEqual([tieA]);
    expect(orderMoves([tieA, tieB], pos)).toEqual([tieA, tieB]);
    expect(orderMoves([tieB, tieA], pos)).toEqual([tieB, tieA]);

    const blackPos = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('a1'))
      .blackMan(sq('d6'), sq('d4'))
      .build();
    const blackAdvMore: Move = { from: sq('d4'), path: [sq('e3')], captured: [], promotes: false };
    const blackAdvLess: Move = { from: sq('d6'), path: [sq('e5')], captured: [], promotes: false };
    expect(scoreMoveForOrdering(blackAdvMore, blackPos)).toBe(80);
    expect(scoreMoveForOrdering(blackAdvMore, blackPos)).toBeGreaterThan(
      scoreMoveForOrdering(blackAdvLess, blackPos),
    );
  });
});

describe('Quiescence search behavior', () => {
  it('returns terminal loss score adjusted by ply when side to move has no legal moves', () => {
    const lossForTurn = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('c3'))
      .build();
    const stats = emptyStats();
    expect(
      quiescenceSearch(lossForTurn, 3, -1000000, 1000000, 4, DEFAULT_EVALUATION_WEIGHTS, stats),
    ).toBe(-(WIN_SCORE - 3));
    expect(stats.nodesVisited).toBe(1);
    expect(stats.quiescenceNodes).toBe(1);
  });

  it('returns DRAW_SCORE immediately for drawn positions in quiescence', () => {
    const drawPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('c3'))
      .blackKing(sq('d4'))
      .endgameHalfMoves(10)
      .build();
    expect(
      quiescenceSearch(drawPos, 2, -1000000, 1000000, 4, DEFAULT_EVALUATION_WEIGHTS, emptyStats()),
    ).toBe(DRAW_SCORE);
  });

  it('returns static evaluation when remainingDepth is 0 and explores deeper when remainingDepth increases', () => {
    const chainPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('a1'))
      .blackMan(sq('d4'), sq('f6'), sq('g7'))
      .build();

    expect(
      quiescenceSearch(chainPos, 1, -1000000, 1000000, 0, DEFAULT_EVALUATION_WEIGHTS, emptyStats()),
    ).toBe(evaluatePosition(chainPos, 'white', DEFAULT_EVALUATION_WEIGHTS));

    const depth1 = quiescenceSearch(
      chainPos,
      1,
      -1000000,
      1000000,
      1,
      DEFAULT_EVALUATION_WEIGHTS,
      emptyStats(),
    );
    const depth4Stats = emptyStats();
    const depth4 = quiescenceSearch(
      chainPos,
      1,
      -1000000,
      1000000,
      4,
      DEFAULT_EVALUATION_WEIGHTS,
      depth4Stats,
    );
    expect(depth4).not.toBe(depth1);
    expect(depth4Stats.cutoffs).toBe(0);

    const multiCaptureChoice = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('g3'))
      .blackMan(sq('d4'), sq('f4'), sq('f6'))
      .build();
    const wideWindowStats = emptyStats();
    const wideScore = quiescenceSearch(
      multiCaptureChoice,
      0,
      -1000000,
      1000000,
      8,
      DEFAULT_EVALUATION_WEIGHTS,
      wideWindowStats,
    );
    const plainWideScore = plainMinimaxSearch(
      multiCaptureChoice,
      1,
      DEFAULT_EVALUATION_WEIGHTS,
      true,
      8,
    );
    expect(wideScore).toBeGreaterThan(0);
    expect(wideWindowStats.cutoffs).toBeGreaterThanOrEqual(1);
    expect(plainWideScore.score).toBeDefined();

    const narrowCutoffStats = emptyStats();
    const narrowScore = quiescenceSearch(
      multiCaptureChoice,
      0,
      -1000000,
      wideScore - 1,
      8,
      DEFAULT_EVALUATION_WEIGHTS,
      narrowCutoffStats,
    );
    expect(narrowScore).toBeGreaterThanOrEqual(wideScore);
    expect(narrowCutoffStats.cutoffs).toBeGreaterThanOrEqual(1);
    expect(narrowCutoffStats.quiescenceNodes).toBeLessThanOrEqual(
      wideWindowStats.quiescenceNodes,
    );
  });

  it('triggers beta cutoff and honors immediate and mid-loop abort callbacks in quiescence', () => {
    const capturePos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('g3'))
      .blackMan(sq('d4'), sq('f4'), sq('f6'))
      .build();

    const cutoffStats = emptyStats();
    const cutoffScore = quiescenceSearch(
      capturePos,
      1,
      -1000000,
      -500000,
      4,
      DEFAULT_EVALUATION_WEIGHTS,
      cutoffStats,
    );
    expect(cutoffStats.cutoffs).toBeGreaterThanOrEqual(1);
    expect(cutoffScore).toBeGreaterThan(-500000);

    const immediateAbort = quiescenceSearch(
      capturePos,
      1,
      -1000000,
      1000000,
      4,
      DEFAULT_EVALUATION_WEIGHTS,
      emptyStats(),
      () => true,
    );
    expect(immediateAbort).toBe(
      evaluatePosition(capturePos, 'white', DEFAULT_EVALUATION_WEIGHTS),
    );

    let checks = 0;
    const midLoopAbort = quiescenceSearch(
      capturePos,
      1,
      -1000000,
      1000000,
      4,
      DEFAULT_EVALUATION_WEIGHTS,
      emptyStats(),
      () => {
        checks++;
        return checks >= 2;
      },
    );
    expect(checks).toBeGreaterThanOrEqual(2);
    expect(midLoopAbort).not.toBe(immediateAbort);
  });
});

describe('RandomBot, TranspositionTable, and numeric option validation', () => {
  it('handles DeterministicPrng zero-seed fallback, bounds, and RandomBot defaults', () => {
    const prngZero = new DeterministicPrng(0);
    const prngFallback = new DeterministicPrng(0x6d2b79f5);
    expect(prngZero.nextFloat()).toBe(prngFallback.nextFloat());

    const prngOne = new DeterministicPrng(1);
    const prngDefault = new DeterministicPrng();
    expect(prngOne.nextFloat()).toBe(prngDefault.nextFloat());
    expect(prngZero.nextInt(-5)).toBe(0);
    expect(prngZero.nextInt(0)).toBe(0);
    expect(prngZero.nextInt(1)).toBe(0);

    const defaultBot = new RandomBot();
    const emptyObjBot = new RandomBot({});
    expect(defaultBot.seed).toBe(1);
    expect(emptyObjBot.seed).toBe(1);
    const pos = createInitialPosition(ukrainianRules);
    expect(defaultBot.chooseMove(pos)).toEqual(emptyObjBot.chooseMove(pos));
  });

  it('deep-freezes TranspositionTable entries, overwrites equal depth, and evicts oldest entry at capacity', () => {
    const tt = new TranspositionTable(10);
    const move: Move = {
      from: sq('c3'),
      path: [sq('e5')],
      captured: [sq('d4')],
      promotes: false,
    };

    expect(tt.lookup(999n)).toBeUndefined();
    expect(tt.hitCount).toBe(0);

    tt.store({ key: 1n, depth: 2, score: 10, flag: 'exact', bestMove: move });
    const first = tt.lookup(1n);
    expect(first?.bestMove).toEqual(move);
    expect(Object.isFrozen(first?.bestMove)).toBe(true);
    expect(Object.isFrozen(first?.bestMove?.path)).toBe(true);
    expect(Object.isFrozen(first?.bestMove?.captured)).toBe(true);

    tt.store({ key: 1n, depth: 2, score: 42, flag: 'lowerbound', bestMove: null });
    expect(tt.lookup(1n)?.score).toBe(42);
    expect(tt.lookup(1n)?.flag).toBe('lowerbound');

    for (let i = 2; i <= 129; i++) {
      tt.store({ key: BigInt(i), depth: 1, score: i, flag: 'exact', bestMove: null });
    }
    expect(tt.size).toBe(128);
    expect(tt.lookup(1n)).toBeUndefined();
    expect(tt.lookup(129n)?.score).toBe(129);
  });

  it.each<[string, () => unknown, RegExp]>([
    ['MinimaxBot depth NaN', () => new MinimaxBot({ depth: Number.NaN }), /depth must be a positive integer/],
    ['MinimaxBot depth Infinity', () => new MinimaxBot({ depth: Number.POSITIVE_INFINITY }), /depth must be a positive integer/],
    ['MinimaxBot depth 0', () => new MinimaxBot(0), /depth must be a positive integer/],
    ['MinimaxBot depth fraction', () => new MinimaxBot(2.5), /depth must be a positive integer/],
    ['MinimaxBot search customDepth fraction', () => new MinimaxBot(2).search(createInitialPosition(englishRules), 2.5), /depth must be a positive integer/],
    ['MinimaxBot search customDepth NaN', () => new MinimaxBot(2).search(createInitialPosition(englishRules), Number.NaN), /depth must be a positive integer/],
    ['MinimaxBot quiescenceMaxDepth negative', () => new MinimaxBot({ depth: 2, quiescenceMaxDepth: -1 }), /quiescenceMaxDepth must be a non-negative integer/],
    ['IterativeBot timeMs NaN', () => new IterativeBot({ timeMs: Number.NaN }), /timeMs must be a positive finite number/],
    ['IterativeBot timeMs Infinity', () => new IterativeBot({ timeMs: Number.POSITIVE_INFINITY }), /timeMs must be a positive finite number/],
    ['IterativeBot timeMs 0', () => new IterativeBot({ timeMs: 0 }), /timeMs must be a positive finite number/],
    ['IterativeBot maxDepth 0', () => new IterativeBot({ timeMs: 10, maxDepth: 0 }), /maxDepth must be a positive integer/],
    ['IterativeBot maxDepth fraction', () => new IterativeBot({ timeMs: 10, maxDepth: 3.5 }), /maxDepth must be a positive integer/],
    ['TranspositionTable capacity NaN', () => new TranspositionTable(Number.NaN), /ttMaxEntries must be a positive integer/],
    ['TranspositionTable capacity 0', () => new TranspositionTable(0), /ttMaxEntries must be a positive integer/],
    ['RandomBot seed NaN', () => new RandomBot(Number.NaN), /seed must be a safe integer/],
    ['Evaluation weights NaN', () => createEvaluationWeights({ manValue: Number.NaN }), /weights\.manValue must be a finite number/],
    [
      'runTournament rounds NaN',
      () =>
        runTournament({
          rules: ukrainianRules,
          playerA: { name: 'a', createBot: (s) => new RandomBot(s) },
          playerB: { name: 'b', createBot: (s) => new RandomBot(s) },
          rounds: Number.NaN,
        }),
      /rounds must be a positive integer/,
    ],
    [
      'runTournament rounds 0',
      () =>
        runTournament({
          rules: ukrainianRules,
          playerA: { name: 'a', createBot: (s) => new RandomBot(s) },
          playerB: { name: 'b', createBot: (s) => new RandomBot(s) },
          rounds: 0,
        }),
      /rounds must be a positive integer/,
    ],
  ])('throws RangeError for invalid numeric option (%s)', (_label, action, pattern) => {
    expect(action).toThrow(RangeError);
    expect(action).toThrow(pattern);
  });
});

describe('MinimaxBot, IterativeBot, searchFixedDepth, and Tournament internals', () => {
  it('initializes MinimaxBot and IterativeBot default options accurately', () => {
    const defaultMinimax = new MinimaxBot();
    expect(defaultMinimax.depth).toBe(DEFAULT_SEARCH_DEPTH);
    expect(defaultMinimax.useMoveOrdering).toBe(true);
    expect(defaultMinimax.useTranspositionTable).toBe(true);
    expect(defaultMinimax.useQuiescence).toBe(false);
    expect(defaultMinimax.quiescenceMaxDepth).toBe(DEFAULT_QUIESCENCE_MAX_DEPTH);

    const defaultIter = new IterativeBot({ timeMs: 100 });
    expect(defaultIter.useMoveOrdering).toBe(true);
    expect(defaultIter.useTranspositionTable).toBe(true);
    expect(defaultIter.useQuiescence).toBe(false);
    expect(defaultIter.quiescenceMaxDepth).toBe(DEFAULT_QUIESCENCE_MAX_DEPTH);
  });

  it('respects disabled transposition table and custom search depth on MinimaxBot', () => {
    const noTtBot = new MinimaxBot({
      depth: 1,
      useMoveOrdering: false,
      useTranspositionTable: false,
      useQuiescence: true,
      quiescenceMaxDepth: 2,
      ttMaxEntries: 256,
    });
    const res = noTtBot.search(createInitialPosition(ukrainianRules), 2);
    expect(res.depth).toBe(2);
    expect(res.stats.ttHits).toBe(0);
    expect(res.stats.ttStores).toBe(0);
  });

  it('normalizes mate scores by ply distance when storing and reusing transposition table entries', () => {
    const winInTwo = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .blackMan(sq('e5'))
      .build();
    const mateBot = new MinimaxBot({ depth: 3 });
    const first = mateBot.search(winInTwo, 3);
    const second = mateBot.search(winInTwo, 3);
    expect(first.score).toBe(WIN_SCORE - 1);
    expect(second.score).toBe(WIN_SCORE - 1);
    expect(second.stats.ttHits).toBeGreaterThanOrEqual(1);

    const start = createInitialPosition(ukrainianRules);
    const child0 = start.apply(start.legalMoves()[0]);
    const ttMate = new TranspositionTable(256);
    ttMate.store({
      key: child0.searchKeyWithCap(20),
      depth: 2,
      score: -(WIN_SCORE - 3) - 1,
      flag: 'exact',
      bestMove: null,
    });
    const mateOutcome = searchFixedDepth(
      start,
      3,
      {
        useMoveOrdering: false,
        useQuiescence: false,
        quiescenceMaxDepth: 4,
        weights: DEFAULT_EVALUATION_WEIGHTS,
      },
      ttMate,
      emptyStats(),
      { aborted: false },
    );
    expect(mateOutcome?.score).toBe(WIN_SCORE - 3);
  });

  it('reports exact elapsedMs from an injected clock and stops at the time boundary in IterativeBot', () => {
    const start = createInitialPosition(ukrainianRules);
    const exactClockTimes = [100, 110, 110];
    let idx = 0;
    const exactBoundaryIter = new IterativeBot({
      timeMs: 10,
      maxDepth: 4,
      clock: () => exactClockTimes[Math.min(idx++, exactClockTimes.length - 1)],
    });
    const res = exactBoundaryIter.search(start);
    expect(res.depth).toBe(1);
    expect(res.stats.elapsedMs).toBe(10);
    expect(
      start.legalMoves().some((m) => movesEqual(m, res.bestMove)),
    ).toBe(true);

    let midTicks = 0;
    const midDepthAbortIter = new IterativeBot({
      timeMs: 100,
      maxDepth: 6,
      clock: () => {
        midTicks++;
        return midTicks >= 25 ? 101 : midTicks;
      },
    });
    const midRes = midDepthAbortIter.search(start);
    expect(midRes.depth).toBeGreaterThanOrEqual(1);
    expect(midRes.depth).toBeLessThan(6);
    expect(midRes.score).toBe(plainMinimaxSearch(start, midRes.depth).score);
    expect(midRes.stats.elapsedMs).toBe(100);
  });

  it('aborts searchFixedDepth cleanly at root, mid-tree, and inside quiescence', () => {
    const baseConfig = {
      useMoveOrdering: true,
      useQuiescence: false,
      quiescenceMaxDepth: 4,
      weights: DEFAULT_EVALUATION_WEIGHTS,
    };
    const terminalPos = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('c3'))
      .build();
    expect(() =>
      searchFixedDepth(terminalPos, 2, baseConfig, null, emptyStats(), { aborted: false }),
    ).toThrow(NoLegalMoveError);

    const start = createInitialPosition(ukrainianRules);
    const rootAbort: SearchAbortControl = { aborted: false, checkAbort: () => true };
    expect(
      searchFixedDepth(start, 2, baseConfig, null, emptyStats(), rootAbort),
    ).toBeNull();
    expect(rootAbort.aborted).toBe(true);

    let step = 0;
    const midAbort: SearchAbortControl = {
      aborted: false,
      checkAbort: () => {
        step++;
        return step >= 3;
      },
    };
    expect(
      searchFixedDepth(start, 3, baseConfig, null, emptyStats(), midAbort),
    ).toBeNull();
    expect(midAbort.aborted).toBe(true);

    const capturePos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('g3'))
      .blackMan(sq('e5'), sq('f6'))
      .build();
    let qStep = 0;
    const qAbort: SearchAbortControl = {
      aborted: false,
      checkAbort: () => {
        qStep++;
        return qStep >= 5;
      },
    };
    expect(
      searchFixedDepth(
        capturePos,
        2,
        { ...baseConfig, useQuiescence: true },
        null,
        emptyStats(),
        qAbort,
      ),
    ).toBeNull();
    expect(qAbort.aborted).toBe(true);
  });

  it('returns cached exact scores and narrows alpha-beta bounds from transposition table entries', () => {
    const start = createInitialPosition(ukrainianRules);
    const baseConfig = {
      useMoveOrdering: false,
      useQuiescence: false,
      quiescenceMaxDepth: 4,
      weights: DEFAULT_EVALUATION_WEIGHTS,
    };

    const ttExact = new TranspositionTable(256);
    for (const move of start.legalMoves()) {
      const child = start.apply(move);
      ttExact.store({
        key: child.searchKeyWithCap(20),
        depth: 2,
        score: -777,
        flag: 'exact',
        bestMove: null,
      });
    }
    const exactStats = emptyStats();
    const exactOutcome = searchFixedDepth(
      start,
      3,
      baseConfig,
      ttExact,
      exactStats,
      { aborted: false },
    );
    expect(exactOutcome?.score).toBe(777);
    expect(exactStats.nodesVisited).toBe(start.legalMoves().length);
    expect(exactStats.ttStores).toBe(1);
    expect(ttExact.lookup(start.searchKeyWithCap(20))?.flag).toBe('exact');

    const legalStart = start.legalMoves();
    const child0 = start.apply(legalStart[0]);
    const child1 = start.apply(legalStart[1]);

    const ttLowerCutoff = new TranspositionTable(256);
    ttLowerCutoff.store({ key: child0.searchKeyWithCap(20), depth: 2, score: -100, flag: 'exact', bestMove: null });
    ttLowerCutoff.store({ key: child1.searchKeyWithCap(20), depth: 2, score: -50, flag: 'lowerbound', bestMove: null });
    const lowerCutoffStats = emptyStats();
    const lowerCutoffOutcome = searchFixedDepth(start, 3, baseConfig, ttLowerCutoff, lowerCutoffStats, { aborted: false });
    expect(lowerCutoffOutcome?.score).toBeGreaterThanOrEqual(100);
    expect(lowerCutoffStats.cutoffs).toBeGreaterThanOrEqual(1);

    const ttLowerNoCutoff = new TranspositionTable(256);
    ttLowerNoCutoff.store({ key: child0.searchKeyWithCap(20), depth: 2, score: -100, flag: 'exact', bestMove: null });
    ttLowerNoCutoff.store({ key: child1.searchKeyWithCap(20), depth: 2, score: -500, flag: 'lowerbound', bestMove: null });
    const lowerNoCutoffStats = emptyStats();
    searchFixedDepth(start, 3, baseConfig, ttLowerNoCutoff, lowerNoCutoffStats, { aborted: false });
    expect(lowerNoCutoffStats.nodesVisited).toBeGreaterThan(
      lowerCutoffStats.nodesVisited,
    );

    const ttUpperCutoff = new TranspositionTable(256);
    ttUpperCutoff.store({ key: child0.searchKeyWithCap(20), depth: 2, score: -200, flag: 'exact', bestMove: null });
    ttUpperCutoff.store({ key: child1.searchKeyWithCap(20), depth: 2, score: -500, flag: 'upperbound', bestMove: null });
    const upperCutoffStats = emptyStats();
    const upperOutcome = searchFixedDepth(start, 3, baseConfig, ttUpperCutoff, upperCutoffStats, { aborted: false });
    expect(upperOutcome?.score).toBeGreaterThanOrEqual(200);
    expect(upperCutoffStats.ttHits).toBeGreaterThanOrEqual(2);

    const ttUpperAtBeta = new TranspositionTable(256);
    const child1Child = child1.apply(child1.legalMoves()[0]);
    ttUpperAtBeta.store({ key: child0.searchKeyWithCap(20), depth: 2, score: 500, flag: 'exact', bestMove: null });
    ttUpperAtBeta.store({ key: child1Child.searchKeyWithCap(20), depth: 1, score: -600, flag: 'upperbound', bestMove: null });
    const upperBetaStats = emptyStats();
    searchFixedDepth(start, 3, baseConfig, ttUpperAtBeta, upperBetaStats, { aborted: false });
    expect(upperBetaStats.ttHits).toBeGreaterThanOrEqual(2);
  });

  it('generates deterministic opening positions and runs seeded tournaments with standings and max-plies draw', () => {
    expect(generateOpeningPosition(ukrainianRules, 0, 1).repetitionKey).toBe(
      createInitialPosition(ukrainianRules).repetitionKey,
    );

    const seedsA: number[] = [];
    const seedsB: number[] = [];
    const seededTourney = runTournament({
      rules: ukrainianRules,
      playerA: {
        name: 'a',
        createBot: (seed) => {
          seedsA.push(seed);
          return new RandomBot(seed);
        },
      },
      playerB: {
        name: 'b',
        createBot: (seed) => {
          seedsB.push(seed);
          return new RandomBot(seed);
        },
      },
      rounds: 2,
      seed: 10,
      openingRandomPlies: 2,
      maxPliesPerGame: 2,
    });
    expect(seedsA).toEqual([1019, 1022, 2028, 2031]);
    expect(seedsB).toEqual([1020, 1021, 2029, 2030]);
    expect(seededTourney.games.every((g) => g.plies === 2)).toBe(true);

    const drawTourney = runTournament({
      rules: ukrainianRules,
      playerA: { name: 'a', createBot: (seed) => new RandomBot(seed) },
      playerB: { name: 'b', createBot: (seed) => new RandomBot(seed) },
      rounds: 1,
      openingRandomPlies: 2,
      maxPliesPerGame: 1,
    });
    expect(drawTourney.games[0].status).toEqual({ kind: 'draw', reason: 'max-plies-exceeded' });
    expect(drawTourney.standings[0]).toEqual({ name: 'a', wins: 0, draws: 2, losses: 0, points: 1 });
    expect(Object.isFrozen(drawTourney)).toBe(true);
    expect(Object.isFrozen(drawTourney.games)).toBe(true);
    expect(Object.isFrozen(drawTourney.standings)).toBe(true);
  });
});
