import { describe, expect, it } from 'vitest';
import { BoardBuilder } from '../../../src/rules/board-builder.js';
import { movesEqual } from '../../../src/rules/move-generator.js';
import { createInitialPosition } from '../../../src/rules/position.js';
import { Move } from '../../../src/rules/types.js';
import {
  internationalRules,
  ukrainianRules,
} from '../../../src/rules/variants/index.js';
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
  SearchStats,
} from '../../../src/search/types.js';
import { sq } from '../../helpers/sq.js';

function emptyStats(): SearchStats {
  return {
    nodesVisited: 0,
    quiescenceNodes: 0,
    cutoffs: 0,
    ttHits: 0,
    ttStores: 0,
    elapsedMs: 0,
  };
}

describe('Evaluation weights and feature scoring', () => {
  it('returns default weights when no overrides provided and applies every override field', () => {
    expect(createEvaluationWeights()).toBe(DEFAULT_EVALUATION_WEIGHTS);
    expect(DEFAULT_EVALUATION_WEIGHTS).toEqual({
      manValue: 100,
      kingValue: 300,
      advancementWeight: 4,
      centerWeight: 8,
      backRankWeight: 10,
      edgePenalty: 4,
      mainDiagonalKingBonus: 12,
      mobilityWeight: 2,
      supportWeight: 5,
      tempoBonus: 3,
    });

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
    expect(full).toEqual({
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
  });

  it('scores material, advancement, back rank, edge penalty, center, support, mobility, and tempo exactly', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c1'), sq('a3'), sq('d4'))
      .blackMan(sq('f8'), sq('h6'), sq('e5'))
      .build();

    expect(evaluatePosition(pos)).toBe(DEFAULT_EVALUATION_WEIGHTS.tempoBonus);
    expect(evaluatePosition(pos, 'black')).toBe(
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

    const centerVsEdge = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'))
      .blackMan(sq('h6'))
      .build();
    const zeroTempo = createEvaluationWeights({ tempoBonus: 0 });
    expect(evaluatePosition(centerVsEdge, 'white', zeroTempo)).toBe(
      8 + 4 - (4 - 4 + 2),
    );

    const supportedPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('d4'), sq('c3'), sq('e3'))
      .blackMan(sq('e5'), sq('d6'), sq('f6'))
      .build();
    const blockedSupport = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('d4'), sq('c3'), sq('e3'))
      .blackMan(sq('e5'), sq('f6'), sq('b6'))
      .build();
    expect(evaluatePosition(supportedPos, 'white', zeroTempo)).toBe(0);
    expect(evaluatePosition(blockedSupport, 'white', zeroTempo)).toBeGreaterThan(
      0,
    );

    const oneSupporterVsNone = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('b2'))
      .blackMan(sq('f6'), sq('b8'))
      .build();
    const supportOnly = createEvaluationWeights({
      manValue: 0,
      kingValue: 0,
      advancementWeight: 0,
      centerWeight: 0,
      backRankWeight: 0,
      edgePenalty: 0,
      mainDiagonalKingBonus: 0,
      mobilityWeight: 0,
      supportWeight: 5,
      tempoBonus: 0,
    });
    expect(evaluatePosition(oneSupporterVsNone, 'white', supportOnly)).toBe(5);
  });

  it('scores king value, main diagonal bonus, king mobility, and 10x10 international board accurately', () => {
    const zeroTempo = createEvaluationWeights({ tempoBonus: 0 });
    const kingMainDiag = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .blackKing(sq('c5'))
      .build();
    expect(evaluatePosition(kingMainDiag, 'white', zeroTempo)).toBe(12);

    const kingVsMan = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .blackMan(sq('e5'))
      .build();
    expect(evaluatePosition(kingVsMan, 'white', zeroTempo)).toBeGreaterThan(200);

    const kingMobilityOnly = createEvaluationWeights({
      manValue: 0,
      kingValue: 0,
      advancementWeight: 0,
      centerWeight: 0,
      backRankWeight: 0,
      edgePenalty: 0,
      mainDiagonalKingBonus: 0,
      mobilityWeight: 2,
      supportWeight: 0,
      tempoBonus: 0,
    });
    const centerVsCornerKing = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .blackKing(sq('h8'))
      .build();
    expect(
      evaluatePosition(centerVsCornerKing, 'white', kingMobilityOnly),
    ).toBe((4 - 1) * 2);

    const intlStart = createInitialPosition(internationalRules);
    expect(evaluatePosition(intlStart, 'white')).toBe(
      DEFAULT_EVALUATION_WEIGHTS.tempoBonus,
    );

    const centerOnly = createEvaluationWeights({
      manValue: 0,
      kingValue: 0,
      advancementWeight: 0,
      centerWeight: 8,
      backRankWeight: 0,
      edgePenalty: 0,
      mainDiagonalKingBonus: 0,
      mobilityWeight: 0,
      supportWeight: 0,
      tempoBonus: 0,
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

    const supportOnly = createEvaluationWeights({
      manValue: 0,
      kingValue: 0,
      advancementWeight: 0,
      centerWeight: 0,
      backRankWeight: 0,
      edgePenalty: 0,
      mainDiagonalKingBonus: 0,
      mobilityWeight: 0,
      supportWeight: 5,
      tempoBonus: 0,
    });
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

    const mobilityOnly = createEvaluationWeights({
      manValue: 0,
      kingValue: 0,
      advancementWeight: 0,
      centerWeight: 0,
      backRankWeight: 0,
      edgePenalty: 0,
      mainDiagonalKingBonus: 0,
      mobilityWeight: 2,
      supportWeight: 0,
      tempoBonus: 0,
    });
    const blockedMan = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('d4'), sq('c5'), sq('e5'))
      .blackMan(sq('b6'), sq('d6'), sq('f6'))
      .build();
    expect(evaluatePosition(blockedMan, 'white', mobilityOnly)).toBe(-4);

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
    expect(evaluatePosition(unblockedKing, 'white', mobilityOnly)).toBeGreaterThan(
      evaluatePosition(blockedKing, 'white', mobilityOnly),
    );
  });
});

describe('Move ordering details', () => {
  it('scores ttBestMove, multi-captures, promotions, advancement, and center priority', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('b6'), sq('c3'), sq('a3'))
      .blackMan(sq('h6'))
      .build();

    const quietEdge: Move = {
      from: sq('a3'),
      path: [sq('b4')],
      captured: [],
      promotes: false,
    };
    const quietCenter: Move = {
      from: sq('c3'),
      path: [sq('d4')],
      captured: [],
      promotes: false,
    };
    const quietPromo: Move = {
      from: sq('b6'),
      path: [sq('a7')],
      captured: [],
      promotes: true,
    };
    const singleCapture: Move = {
      from: sq('c3'),
      path: [sq('e5')],
      captured: [sq('d4')],
      promotes: false,
    };
    const doubleCapture: Move = {
      from: sq('c3'),
      path: [sq('e5'), sq('c7')],
      captured: [sq('d4'), sq('d6')],
      promotes: false,
    };

    expect(scoreMoveForOrdering(quietEdge, pos, quietEdge)).toBe(100000);
    expect(scoreMoveForOrdering(quietEdge, pos)).toBe(55);
    expect(scoreMoveForOrdering(quietCenter, pos)).toBe(65);
    expect(scoreMoveForOrdering(quietPromo, pos)).toBe(5070);
    expect(scoreMoveForOrdering(singleCapture, pos)).toBe(11075);
    expect(scoreMoveForOrdering(doubleCapture, pos)).toBe(12080);

    const ordered = orderMoves(
      [quietEdge, quietCenter, quietPromo, singleCapture, doubleCapture],
      pos,
      quietEdge,
    );
    expect(ordered).toEqual([
      quietEdge,
      doubleCapture,
      singleCapture,
      quietPromo,
      quietCenter,
    ]);

    const empty = orderMoves([], pos);
    expect(empty).toEqual([]);
    const single = orderMoves([quietCenter], pos);
    expect(single).toEqual([quietCenter]);

    const blackPos = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('a1'))
      .blackMan(sq('d6'), sq('d4'))
      .build();
    const blackAdvMore: Move = {
      from: sq('d4'),
      path: [sq('e3')],
      captured: [],
      promotes: false,
    };
    const blackAdvLess: Move = {
      from: sq('d6'),
      path: [sq('e5')],
      captured: [],
      promotes: false,
    };
    expect(scoreMoveForOrdering(blackAdvMore, blackPos)).toBe(80);
    expect(scoreMoveForOrdering(blackAdvMore, blackPos)).toBeGreaterThan(
      scoreMoveForOrdering(blackAdvLess, blackPos),
    );

    const tieA: Move = {
      from: sq('c3'),
      path: [sq('d4')],
      captured: [],
      promotes: false,
    };
    const tieB: Move = {
      from: sq('e3'),
      path: [sq('d4')],
      captured: [],
      promotes: false,
    };
    expect(orderMoves([tieA, tieB], pos)).toEqual([tieA, tieB]);
    expect(orderMoves([tieB, tieA], pos)).toEqual([tieB, tieA]);
  });
});

describe('Quiescence search edge cases', () => {
  it('handles terminal wins, draws, quiet positions, depth zero, cutoffs, and abort callbacks', () => {
    const lossForTurn = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('c3'))
      .build();
    const s1 = emptyStats();
    expect(
      quiescenceSearch(
        lossForTurn,
        3,
        -1000000,
        1000000,
        4,
        DEFAULT_EVALUATION_WEIGHTS,
        s1,
      ),
    ).toBe(-(WIN_SCORE - 3));
    expect(s1.nodesVisited).toBe(1);
    expect(s1.quiescenceNodes).toBe(1);

    const drawPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('a1'))
      .blackKing(sq('h8'))
      .endgameHalfMoves(10)
      .build();
    expect(
      quiescenceSearch(
        drawPos,
        2,
        -1000000,
        1000000,
        4,
        DEFAULT_EVALUATION_WEIGHTS,
        emptyStats(),
      ),
    ).toBe(DRAW_SCORE);

    const capturePos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('g3'))
      .blackMan(sq('d4'), sq('f4'), sq('f6'))
      .build();

    expect(
      quiescenceSearch(
        capturePos,
        1,
        -1000000,
        1000000,
        0,
        DEFAULT_EVALUATION_WEIGHTS,
        emptyStats(),
      ),
    ).toBe(evaluatePosition(capturePos, 'white', DEFAULT_EVALUATION_WEIGHTS));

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

    const immediateAbortScore = quiescenceSearch(
      capturePos,
      1,
      -1000000,
      1000000,
      4,
      DEFAULT_EVALUATION_WEIGHTS,
      emptyStats(),
      () => true,
    );
    expect(immediateAbortScore).toBe(
      evaluatePosition(capturePos, 'white', DEFAULT_EVALUATION_WEIGHTS),
    );

    let checks = 0;
    const secondMoveAbort = quiescenceSearch(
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
    const drawWithCapture = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('c3'))
      .blackKing(sq('d4'))
      .endgameHalfMoves(10)
      .build();
    expect(
      quiescenceSearch(
        drawWithCapture,
        2,
        -1000000,
        1000000,
        4,
        DEFAULT_EVALUATION_WEIGHTS,
        emptyStats(),
      ),
    ).toBe(DRAW_SCORE);

    const chainPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('a1'))
      .blackMan(sq('d4'), sq('f6'), sq('g7'))
      .build();
    const chainDepth1 = quiescenceSearch(
      chainPos,
      1,
      -1000000,
      1000000,
      1,
      DEFAULT_EVALUATION_WEIGHTS,
      emptyStats(),
    );
    const chainDepth4 = quiescenceSearch(
      chainPos,
      1,
      -1000000,
      1000000,
      4,
      DEFAULT_EVALUATION_WEIGHTS,
      emptyStats(),
    );
    expect(chainDepth4).not.toBe(chainDepth1);

    const staticEvalCapture = evaluatePosition(
      capturePos,
      'white',
      DEFAULT_EVALUATION_WEIGHTS,
    );
    expect(secondMoveAbort).not.toBe(staticEvalCapture);
    expect(Number.isFinite(secondMoveAbort)).toBe(true);
    expect(checks).toBeGreaterThanOrEqual(2);
  });
});

describe('RandomBot, TranspositionTable, MinimaxBot, IterativeBot, and Tournament edge cases', () => {
  it('covers DeterministicPrng and RandomBot defaults and zero-seed handling', () => {
    const prngZero = new DeterministicPrng(0);
    const prngFallback = new DeterministicPrng(0x6d2b79f5);
    expect(prngZero.nextFloat()).toBe(prngFallback.nextFloat());

    const prngOne = new DeterministicPrng(1);
    const prngDefault = new DeterministicPrng();
    const firstOne = prngOne.nextFloat();
    expect(firstOne).toBe(prngDefault.nextFloat());
    expect(firstOne).toBeCloseTo(0.6270739405881613, 10);
    expect(prngZero.nextInt(-5)).toBe(0);
    expect(prngZero.nextInt(0)).toBe(0);
    expect(prngZero.nextInt(1)).toBe(0);

    const samples = Array.from({ length: 20 }, () => prngOne.nextInt(10));
    expect(samples.every((n) => Number.isInteger(n) && n >= 0 && n < 10)).toBe(
      true,
    );
    expect(samples.some((n) => n > 0)).toBe(true);

    const defaultBot = new RandomBot();
    const emptyObjBot = new RandomBot({});
    expect(defaultBot.seed).toBe(1);
    expect(emptyObjBot.seed).toBe(1);
    const pos = createInitialPosition(ukrainianRules);
    expect(defaultBot.chooseMove(pos)).toEqual(emptyObjBot.chooseMove(pos));

    const terminalPos = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('c3'))
      .build();
    expect(() => defaultBot.chooseMove(terminalPos)).toThrow(
      /RandomBot cannot choose a move: no legal moves available/,
    );
  });

  it('covers TranspositionTable clamping, deep freezing, same-depth overwrite, and oldest eviction', () => {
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

    tt.store({
      key: 1n,
      depth: 2,
      score: 42,
      flag: 'lowerbound',
      bestMove: null,
    });
    expect(tt.lookup(1n)?.score).toBe(42);
    expect(tt.lookup(1n)?.flag).toBe('lowerbound');

    for (let i = 2; i <= 129; i++) {
      tt.store({
        key: BigInt(i),
        depth: 1,
        score: i,
        flag: 'exact',
        bestMove: null,
      });
    }
    expect(tt.size).toBe(128);
    expect(tt.lookup(1n)).toBeUndefined();
    expect(tt.lookup(129n)?.score).toBe(129);
  });

  it('covers MinimaxBot and IterativeBot options, clamping, quiescence abort, and mate-score TT reuse', () => {
    const defaultBot = new MinimaxBot();
    expect(defaultBot.depth).toBe(DEFAULT_SEARCH_DEPTH);
    expect(defaultBot.useMoveOrdering).toBe(true);
    expect(defaultBot.useTranspositionTable).toBe(true);
    expect(defaultBot.useQuiescence).toBe(false);
    expect(defaultBot.quiescenceMaxDepth).toBe(DEFAULT_QUIESCENCE_MAX_DEPTH);

    const clampedBot = new MinimaxBot(0);
    expect(clampedBot.depth).toBe(1);

    const noOptBot = new MinimaxBot({
      depth: 0,
      useMoveOrdering: false,
      useTranspositionTable: false,
      useQuiescence: true,
      quiescenceMaxDepth: 2,
      ttMaxEntries: 256,
    });
    expect(noOptBot.depth).toBe(1);
    const start = createInitialPosition(ukrainianRules);
    const customRes = noOptBot.search(start, 2);
    expect(customRes.depth).toBe(2);
    expect(customRes.stats.ttHits).toBe(0);
    expect(customRes.stats.ttStores).toBe(0);

    const winInTwo = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('d4'))
      .blackMan(sq('e5'))
      .build();
    const mateBot = new MinimaxBot({ depth: 3 });
    const mateRes1 = mateBot.search(winInTwo, 3);
    const mateRes2 = mateBot.search(winInTwo, 3);
    expect(mateRes1.score).toBe(WIN_SCORE - 1);
    expect(mateRes2.score).toBe(WIN_SCORE - 1);
    expect(mateRes2.stats.ttHits).toBeGreaterThanOrEqual(1);

    const iterZero = new IterativeBot({
      timeMs: 0,
      maxDepth: 0,
      useTranspositionTable: false,
      useQuiescence: true,
    });
    expect(iterZero.timeMs).toBe(1);
    expect(iterZero.maxDepth).toBe(1);
    const zeroRes = iterZero.search(start);
    expect(zeroRes.depth).toBe(1);
    expect(
      start.legalMoves().some((m) => movesEqual(m, iterZero.chooseMove(start))),
    ).toBe(true);

    let t = 0;
    const immediateExpireClock = () => {
      t += 10;
      return t;
    };
    const quickStop = new IterativeBot({
      timeMs: 5,
      maxDepth: 6,
      clock: immediateExpireClock,
    });
    const quickRes = quickStop.search(start);
    expect(quickRes.depth).toBe(1);
    expect(quickRes.stats.elapsedMs).toBeGreaterThanOrEqual(0);

    const tacticalPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('g3'))
      .blackMan(sq('e5'), sq('f6'))
      .build();
    let qTick = 0;
    const qAbortBot = new IterativeBot({
      timeMs: 50,
      maxDepth: 6,
      useQuiescence: true,
      clock: () => {
        qTick += 1;
        return qTick > 25 ? 200 : qTick;
      },
    });
    const qAbortRes = qAbortBot.search(tacticalPos);
    expect(qAbortRes.depth).toBeGreaterThanOrEqual(1);
    expect(qAbortRes.depth).toBeLessThan(6);
  });

  it('covers generateOpeningPosition and all runTournament branches including draws and losses', () => {
    const zeroOpening = generateOpeningPosition(ukrainianRules, 0, 5);
    expect(zeroOpening.repetitionKey).toBe(
      createInitialPosition(ukrainianRules).repetitionKey,
    );

    const openA = generateOpeningPosition(ukrainianRules, 4, 77);
    const openB = generateOpeningPosition(ukrainianRules, 4, 77);
    expect(openA.repetitionKey).toBe(openB.repetitionKey);
    expect(openA.repetitionKey).not.toBe(zeroOpening.repetitionKey);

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
      rounds: 0,
      openingRandomPlies: 2,
      maxPliesPerGame: 1,
    });
    expect(drawTourney.games).toHaveLength(2);
    expect(drawTourney.games[0].plies).toBe(1);
    expect(drawTourney.games[1].plies).toBe(1);
    expect(drawTourney.games[0].round).toBe(1);
    expect(drawTourney.games[0].whiteName).toBe('a');
    expect(drawTourney.games[0].blackName).toBe('b');
    expect(drawTourney.games[1].whiteName).toBe('b');
    expect(drawTourney.games[1].blackName).toBe('a');
    expect(drawTourney.games[0].status).toEqual({
      kind: 'draw',
      reason: 'max-plies-exceeded',
    });
    expect(drawTourney.games[1].status).toEqual({
      kind: 'draw',
      reason: 'max-plies-exceeded',
    });
    expect(drawTourney.standings[0]).toEqual({
      name: 'a',
      wins: 0,
      draws: 2,
      losses: 0,
      points: 1,
    });
    expect(drawTourney.standings[1]).toEqual({
      name: 'b',
      wins: 0,
      draws: 2,
      losses: 0,
      points: 1,
    });
    expect(Object.isFrozen(drawTourney)).toBe(true);
    expect(Object.isFrozen(drawTourney.games)).toBe(true);
    expect(Object.isFrozen(drawTourney.standings)).toBe(true);

    const reverseTourney = runTournament({
      rules: ukrainianRules,
      playerA: { name: 'weak', createBot: (seed) => new RandomBot(seed) },
      playerB: { name: 'strong', createBot: () => new MinimaxBot({ depth: 2 }) },
      rounds: 2,
    });
    expect(reverseTourney.games).toHaveLength(4);
    let expectedWinsA = 0;
    let expectedDrawsA = 0;
    let expectedLossesA = 0;
    for (const g of reverseTourney.games) {
      if (g.status.kind === 'draw') {
        expectedDrawsA++;
      } else if (g.status.kind === 'win') {
        const winnerName = g.status.winner === 'white' ? g.whiteName : g.blackName;
        if (winnerName === 'weak') {
          expectedWinsA++;
        } else {
          expectedLossesA++;
        }
      }
    }
    expect(reverseTourney.standings[0]).toEqual({
      name: 'weak',
      wins: expectedWinsA,
      draws: expectedDrawsA,
      losses: expectedLossesA,
      points: expectedWinsA + expectedDrawsA * 0.5,
    });
    expect(reverseTourney.standings[1]).toEqual({
      name: 'strong',
      wins: expectedLossesA,
      draws: expectedDrawsA,
      losses: expectedWinsA,
      points: expectedLossesA + expectedDrawsA * 0.5,
    });
    expect(reverseTourney.standings[0].losses).toBeGreaterThanOrEqual(2);
  });

  it('exercises searchFixedDepth TT bounds, mate normalization, stats counters, and abort hooks directly', () => {
    const terminalPos = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('c3'))
      .build();
    const baseConfig = {
      useMoveOrdering: true,
      useQuiescence: false,
      quiescenceMaxDepth: 4,
      weights: DEFAULT_EVALUATION_WEIGHTS,
    };

    expect(() =>
      searchFixedDepth(
        terminalPos,
        2,
        baseConfig,
        null,
        emptyStats(),
        { aborted: false },
      ),
    ).toThrow(/Cannot search position: no legal moves available/);

    const start = createInitialPosition(ukrainianRules);
    const rootAbortControl: SearchAbortControl = {
      aborted: false,
      checkAbort: () => true,
    };
    expect(
      searchFixedDepth(
        start,
        2,
        baseConfig,
        null,
        emptyStats(),
        rootAbortControl,
      ),
    ).toBeNull();
    expect(rootAbortControl.aborted).toBe(true);

    let abortStep = 0;
    const midAbortControl: SearchAbortControl = {
      aborted: false,
      checkAbort: () => {
        abortStep++;
        return abortStep >= 3;
      },
    };
    expect(
      searchFixedDepth(
        start,
        3,
        baseConfig,
        null,
        emptyStats(),
        midAbortControl,
      ),
    ).toBeNull();
    expect(midAbortControl.aborted).toBe(true);

    const capturePos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('g3'))
      .blackMan(sq('e5'), sq('f6'))
      .build();
    let qAbortStep = 0;
    const qAbortControl: SearchAbortControl = {
      aborted: false,
      checkAbort: () => {
        qAbortStep++;
        return qAbortStep >= 5;
      },
    };
    const qAborted = searchFixedDepth(
      capturePos,
      2,
      { ...baseConfig, useQuiescence: true },
      null,
      emptyStats(),
      qAbortControl,
    );
    expect(qAborted).toBeNull();
    expect(qAbortControl.aborted).toBe(true);

    const ttExact = new TranspositionTable(256);
    for (const move of start.legalMoves()) {
      const child = start.apply(move);
      ttExact.store({
        key: child.searchKey,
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
    expect(exactStats.ttHits).toBeGreaterThanOrEqual(start.legalMoves().length);
    expect(exactStats.nodesVisited).toBe(start.legalMoves().length);
    expect(exactStats.ttStores).toBe(1);
    expect(ttExact.lookup(start.searchKey)?.flag).toBe('exact');

    const ttLower = new TranspositionTable(256);
    const legalStart = start.legalMoves();
    const child0 = start.apply(legalStart[0]);
    const child1 = start.apply(legalStart[1]);
    ttLower.store({
      key: child0.searchKey,
      depth: 2,
      score: -100,
      flag: 'exact',
      bestMove: null,
    });
    ttLower.store({
      key: child1.searchKey,
      depth: 2,
      score: 500,
      flag: 'lowerbound',
      bestMove: null,
    });
    const lowerStats = emptyStats();
    const lowerOutcome = searchFixedDepth(
      start,
      3,
      { ...baseConfig, useMoveOrdering: false },
      ttLower,
      lowerStats,
      { aborted: false },
    );
    expect(lowerOutcome?.score).toBeGreaterThanOrEqual(100);
    expect(lowerStats.cutoffs).toBeGreaterThanOrEqual(1);

    const ttUpper = new TranspositionTable(256);
    ttUpper.store({
      key: child0.searchKey,
      depth: 2,
      score: -200,
      flag: 'exact',
      bestMove: null,
    });
    ttUpper.store({
      key: child1.searchKey,
      depth: 2,
      score: -500,
      flag: 'upperbound',
      bestMove: null,
    });
    const upperStats = emptyStats();
    const upperOutcome = searchFixedDepth(
      start,
      3,
      { ...baseConfig, useMoveOrdering: false },
      ttUpper,
      upperStats,
      { aborted: false },
    );
    expect(upperOutcome?.score).toBeGreaterThanOrEqual(200);
    expect(upperStats.ttHits).toBeGreaterThanOrEqual(2);

    const ttMate = new TranspositionTable(256);
    ttMate.store({
      key: child0.searchKey,
      depth: 2,
      score: -(WIN_SCORE - 3) - 1,
      flag: 'exact',
      bestMove: null,
    });
    const mateStats = emptyStats();
    const mateOutcome = searchFixedDepth(
      start,
      3,
      { ...baseConfig, useMoveOrdering: false },
      ttMate,
      mateStats,
      { aborted: false },
    );
    expect(mateOutcome?.score).toBe(WIN_SCORE - 3);

    const fullTt = new TranspositionTable(1024);
    const fullStats = emptyStats();
    searchFixedDepth(start, 4, baseConfig, fullTt, fullStats, {
      aborted: false,
    });
    expect(fullStats.nodesVisited).toBeGreaterThan(20);
    expect(fullStats.cutoffs).toBeGreaterThan(0);
    expect(fullStats.ttStores).toBeGreaterThan(5);

    const objBot = new MinimaxBot({ depth: 2 });
    expect(objBot.useMoveOrdering).toBe(true);
    expect(objBot.useTranspositionTable).toBe(true);
    expect(objBot.quiescenceMaxDepth).toBe(DEFAULT_QUIESCENCE_MAX_DEPTH);

    const defaultIter = new IterativeBot({ timeMs: 100 });
    expect(defaultIter.useMoveOrdering).toBe(true);
    expect(defaultIter.useTranspositionTable).toBe(true);
    expect(defaultIter.useQuiescence).toBe(false);
    expect(defaultIter.quiescenceMaxDepth).toBe(DEFAULT_QUIESCENCE_MAX_DEPTH);
    expect(() => defaultIter.chooseMove(terminalPos)).toThrow(
      /IterativeBot cannot choose a move: no legal moves available/,
    );

    const exactClockTimes = [100, 110, 110];
    let exactClockIdx = 0;
    const exactBoundaryIter = new IterativeBot({
      timeMs: 10,
      maxDepth: 4,
      clock: () => exactClockTimes[Math.min(exactClockIdx++, exactClockTimes.length - 1)],
    });
    const boundaryRes = exactBoundaryIter.search(start);
    expect(boundaryRes.depth).toBe(1);
    expect(boundaryRes.stats.elapsedMs).toBe(10);
    expect(boundaryRes.stats.nodesVisited).toBeGreaterThan(0);
    expect(boundaryRes.stats.ttStores).toBeGreaterThan(0);
  });
});
