import { describe, expect, it } from 'vitest';
import { formatMove, parseMove } from '../../../src/notation/move-notation.js';
import { BoardBuilder } from '../../../src/rules/board-builder.js';
import { InvalidPositionError } from '../../../src/rules/errors.js';
import { movesEqual } from '../../../src/rules/move-generator.js';
import {
  createCustomPosition,
  createInitialPosition,
} from '../../../src/rules/position.js';
import { Move, Piece, Position } from '../../../src/rules/types.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../../src/rules/variants/index.js';
import { NoLegalMoveError } from '../../../src/search/errors.js';
import {
  createEvaluationWeights,
  DRAW_SCORE,
  evaluatePosition,
  WIN_SCORE,
} from '../../../src/search/evaluation.js';
import { IterativeBot } from '../../../src/search/iterative-bot.js';
import { MinimaxBot } from '../../../src/search/minimax-bot.js';
import { orderMoves } from '../../../src/search/move-ordering.js';
import { RandomBot } from '../../../src/search/random-bot.js';
import { runTournament } from '../../../src/search/tournament.js';
import { TranspositionTable } from '../../../src/search/transposition-table.js';
import { Bot } from '../../../src/search/types.js';
import { plainMinimaxSearch } from '../../helpers/plain-minimax.js';
import { findLegalMove, sq, sqEn } from '../../helpers/sq.js';
import { rotatePosition180 } from '../../helpers/symmetry.js';

class RecordingBot implements Bot {
  firstSeenKey: bigint | null = null;

  constructor(private readonly log: Position[]) {}

  chooseMove(position: Position): Move {
    if (this.firstSeenKey === null) {
      this.firstSeenKey = position.repetitionKey;
    }
    this.log.push(position);
    return position.legalMoves()[0];
  }
}

function recordingParticipant(
  name: string,
  created: RecordingBot[],
  log: Position[],
) {
  return {
    name,
    createBot: () => {
      const bot = new RecordingBot(log);
      created.push(bot);
      return bot;
    },
  };
}

describe('Bots, search invariants, transposition table contracts, and tournament', () => {
  it('RandomBot always selects a legal move across all three rule variants', () => {
    for (const rules of [ukrainianRules, englishRules, internationalRules]) {
      const bot = new RandomBot(42);
      let pos = createInitialPosition(rules);
      for (let step = 0; step < 15; step++) {
        const legal = pos.legalMoves();
        if (legal.length === 0) {
          break;
        }
        const chosen = bot.chooseMove(pos);
        expect(legal.some((m) => movesEqual(m, chosen))).toBe(true);
        pos = pos.apply(chosen);
      }
    }
  });

  it('RandomBot is deterministic when initialized with the same seed', () => {
    const botA = new RandomBot({ seed: 12345 });
    const botB = new RandomBot(12345);

    let posA = createInitialPosition(ukrainianRules);
    let posB = createInitialPosition(ukrainianRules);

    for (let i = 0; i < 15; i++) {
      const moveA = botA.chooseMove(posA);
      const moveB = botB.chooseMove(posB);
      expect(moveA).toEqual(moveB);
      posA = posA.apply(moveA);
      posB = posB.apply(moveB);
    }
  });

  it('throws NoLegalMoveError when any bot is asked to choose a move in a finished position', () => {
    const terminalPos = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('c3'))
      .build();

    expect(() => new RandomBot(1).chooseMove(terminalPos)).toThrow(
      NoLegalMoveError,
    );
    expect(() => new MinimaxBot(2).chooseMove(terminalPos)).toThrow(
      NoLegalMoveError,
    );
    expect(() =>
      new IterativeBot({ timeMs: 50 }).chooseMove(terminalPos),
    ).toThrow(NoLegalMoveError);
  });

  it('evaluates material, terminal states, and 180-degree board rotation symmetry accurately', () => {
    const whiteWin = new BoardBuilder(ukrainianRules)
      .turn('black')
      .whiteMan(sq('c3'))
      .build();
    expect(evaluatePosition(whiteWin, 'white')).toBe(WIN_SCORE);
    expect(evaluatePosition(whiteWin, 'black')).toBe(-WIN_SCORE);

    const drawPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteKing(sq('a1'))
      .blackKing(sq('h8'))
      .endgameHalfMoves(10)
      .build();
    expect(evaluatePosition(drawPos, 'white')).toBe(DRAW_SCORE);

    const asymmetricPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('g1'), sq('a3'))
      .whiteKing(sq('d4'))
      .blackMan(sq('f4'), sq('b8'), sq('h6'))
      .blackKing(sq('e5'))
      .build();

    const rotated = rotatePosition180(asymmetricPos);
    expect(evaluatePosition(rotated, 'black')).toBe(
      evaluatePosition(asymmetricPos, 'white'),
    );

    const customWeights = createEvaluationWeights({ manValue: 120 });
    expect(customWeights.manValue).toBe(120);
  });

  it('MinimaxBot chooses the winning multi-capture over a single capture', () => {
    const pos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('a3'), sq('g3'))
      .blackMan(sq('b4'), sq('b6'), sq('f4'))
      .build();

    const bot = new MinimaxBot({ depth: 3 });
    const chosen = bot.chooseMove(pos);
    expect(formatMove(chosen, ukrainianRules)).toBe('a3:c5:a7');
    expect(chosen.captured).toHaveLength(2);
  });

  it('does not reuse a stored score for the same pieces with a different king-move clock', () => {
    const makePos = (kingMoveHalfMoves: number) =>
      new BoardBuilder(ukrainianRules)
        .turn('white')
        .whiteKing(sq('e5'), sq('d6'))
        .whiteMan(sq('c3'))
        .blackKing(sq('h4'))
        .blackMan(sq('a7'))
        .kingMoveHalfMoves(kingMoveHalfMoves)
        .build();

    const bot = new MinimaxBot({ depth: 4 });
    bot.search(makePos(0));

    const before = makePos(29);
    const chosen = bot.chooseMove(before);
    expect(before.apply(chosen).status()).toEqual({ kind: 'ongoing' });
  });

  it('binds MinimaxBot and IterativeBot to the rules of their first search and rejects different rules', () => {
    const pieces = new Map<number, Piece>([
      [0, { color: 'black', kind: 'man' }],
      [3, { color: 'white', kind: 'king' }],
      [20, { color: 'black', kind: 'man' }],
      [24, { color: 'white', kind: 'man' }],
    ]);
    const ukrainianPos = createCustomPosition({
      rules: ukrainianRules,
      pieces,
      turn: 'white',
    });
    const ukrainianCopyPos = createCustomPosition({
      rules: { ...ukrainianRules, draw: { ...ukrainianRules.draw } },
      pieces,
      turn: 'white',
    });
    const englishPos = createCustomPosition({
      rules: englishRules,
      pieces,
      turn: 'white',
    });
    const sameDrawDifferentCapturePos = createCustomPosition({
      rules: {
        ...englishRules,
        kingsFly: true,
        menCaptureBackward: true,
      },
      pieces,
      turn: 'white',
    });

    const minimax = new MinimaxBot({ depth: 3 });
    minimax.search(ukrainianPos);
    expect(() => minimax.search(ukrainianCopyPos)).not.toThrow();
    expect(() => minimax.search(englishPos)).toThrow(InvalidPositionError);

    const englishMinimax = new MinimaxBot({ depth: 3 });
    englishMinimax.search(englishPos);
    expect(() => englishMinimax.search(sameDrawDifferentCapturePos)).toThrow(
      InvalidPositionError,
    );

    const iterative = new IterativeBot({ timeMs: 100, maxDepth: 2 });
    iterative.search(ukrainianPos);
    expect(() => iterative.search(ukrainianCopyPos)).not.toThrow();
    expect(() => iterative.search(englishPos)).toThrow(InvalidPositionError);
  });

  it('distinguishes draw-clock distance at search depths above 20 via dynamic clock cap', () => {
    const depth = 24;
    const clockNearLimit = 80 - (depth - 3);
    const buildPos = (kingMoveHalfMoves: number) =>
      new BoardBuilder(englishRules)
        .turn('black')
        .whiteKing(sqEn(30))
        .blackKing(sqEn(3))
        .kingMoveHalfMoves(kingMoveHalfMoves)
        .build();

    const freshScore = new MinimaxBot({ depth }).search(
      buildPos(clockNearLimit),
    ).score;
    const usedBot = new MinimaxBot({ depth });
    usedBot.search(buildPos(0));
    const usedScore = usedBot.search(buildPos(clockNearLimit)).score;

    expect(usedScore).toBe(freshScore);

    const upgradedBot = new MinimaxBot({ depth: 4 });
    upgradedBot.search(buildPos(0), 4);
    expect(upgradedBot.search(buildPos(clockNearLimit), depth).score).toBe(
      freshScore,
    );
  });

  it('reuses transposition table scores only at equal remaining depth', () => {
    const start = createInitialPosition(englishRules);
    const reusedBot = new MinimaxBot({ depth: 5 });
    reusedBot.search(start, 5);

    const expected = new MinimaxBot({
      depth: 3,
      useTranspositionTable: false,
    }).search(start, 3);

    expect(reusedBot.search(start, 3).score).toBe(expected.score);
  });

  it('freezes SearchResult and SearchStats returned by MinimaxBot and IterativeBot', () => {
    const start = createInitialPosition(englishRules);
    const minimaxRes = new MinimaxBot({ depth: 2 }).search(start);
    expect(Object.isFrozen(minimaxRes)).toBe(true);
    expect(Object.isFrozen(minimaxRes.stats)).toBe(true);
    expect(() => Object.assign(minimaxRes, { score: 99999 })).toThrow(TypeError);
    expect(() =>
      Object.assign(minimaxRes.stats, { nodesVisited: 0 }),
    ).toThrow(TypeError);

    const iterRes = new IterativeBot({ timeMs: 500, maxDepth: 2 }).search(start);
    expect(Object.isFrozen(iterRes)).toBe(true);
    expect(Object.isFrozen(iterRes.stats)).toBe(true);
    expect(() => Object.assign(iterRes, { score: 99999 })).toThrow(TypeError);
    expect(() => Object.assign(iterRes.stats, { nodesVisited: 0 })).toThrow(
      TypeError,
    );
  });

  it('reports the exact full-depth score when a position has only one legal move', () => {
    let pos = createInitialPosition(ukrainianRules);
    for (const text of ['g3-f4', 'b6-c5', 'f4-e5', 'f6:d4']) {
      pos = pos.apply(parseMove(text, pos));
    }
    expect(pos.legalMoves()).toHaveLength(1);

    const result = new MinimaxBot({ depth: 4 }).search(pos);
    expect(result.depth).toBe(4);
    expect(result.score).toBe(plainMinimaxSearch(pos, result.depth).score);
  });

  it('matches plain minimax score at depth 4 after a sequence of exchanges', () => {
    let pos = createInitialPosition(ukrainianRules);
    const moves = [
      'g3-f4', 'b6-c5', 'f4-g5', 'f6:h4', 'c3-b4', 'c5-d4',
      'e3:c5', 'c7-b6', 'd2-c3', 'b6:d4', 'c3:e5:c7',
    ];
    for (const text of moves) {
      pos = pos.apply(parseMove(text, pos));
    }

    const abResult = new MinimaxBot({ depth: 4 }).search(pos);
    const plainResult = plainMinimaxSearch(pos, 4);
    expect(abResult.score).toBe(plainResult.score);
    expect(abResult.stats.nodesVisited).toBeLessThan(
      plainResult.stats.nodesVisited,
    );
  });

  it('matches plain minimax score at depth 5 after a sequence of exchanges', () => {
    let pos = createInitialPosition(ukrainianRules);
    const moves = [
      'a3-b4', 'b6-a5', 'e3-f4', 'd6-c5', 'b4:d6', 'c7:e5',
      'f4:d6', 'e7:c5', 'b2-a3', 'd8-e7', 'g3-h4', 'b8-c7',
      'c3-b4', 'a5:c3', 'd2:b4:d6:b8', 'h6-g5', 'f2-e3',
    ];
    for (const text of moves) {
      pos = pos.apply(parseMove(text, pos));
    }

    const abResult = new MinimaxBot({ depth: 5 }).search(pos);
    const plainResult = plainMinimaxSearch(pos, 5);
    expect(abResult.score).toBe(plainResult.score);
    expect(abResult.stats.nodesVisited).toBeLessThan(
      plainResult.stats.nodesVisited,
    );
  });

  it('matches plain minimax with quiescence search and honors quiescenceMaxDepth zero', () => {
    const tacticalPos = new BoardBuilder(ukrainianRules)
      .turn('white')
      .whiteMan(sq('c3'), sq('g3'))
      .blackMan(sq('e5'), sq('f6'))
      .build();

    const qBot = new MinimaxBot({ depth: 2, useQuiescence: true });
    const qResult = qBot.search(tacticalPos);
    const plainQ = plainMinimaxSearch(tacticalPos, 2, undefined, true);

    expect(qResult.score).toBe(plainQ.score);
    expect(qResult.stats.quiescenceNodes).toBeGreaterThan(0);

    const stopAtZeroPos = new BoardBuilder(englishRules)
      .whiteMan(sqEn(12))
      .blackMan(sqEn(3))
      .turn('white')
      .build();
    const zeroQuiescenceBot = new MinimaxBot({
      depth: 1,
      useQuiescence: true,
      quiescenceMaxDepth: 0,
      useTranspositionTable: false,
    });
    expect(zeroQuiescenceBot.search(stopAtZeroPos).stats.quiescenceNodes).toBe(1);
  });

  it('orders the transposition table best move first even when it is a capture', () => {
    const position = new BoardBuilder(englishRules)
      .whiteMan(sqEn(18))
      .blackMan(sqEn(14), sqEn(15))
      .turn('white')
      .build();
    const tableMove = findLegalMove(position, sqEn(18), sqEn(9));
    const ordered = orderMoves(position.legalMoves(), position, tableMove);
    expect(ordered[0]).toEqual(tableMove);
  });

  it('IterativeBot matches plain minimax at completed depth and stops cleanly via deterministic clock', () => {
    const pos = createInitialPosition(ukrainianRules);
    const fixedDepthBot = new IterativeBot({ timeMs: 60000, maxDepth: 4 });
    const res = fixedDepthBot.search(pos);
    expect(res.depth).toBe(4);
    expect(res.score).toBe(plainMinimaxSearch(pos, 4).score);
    expect(pos.legalMoves().some((m) => movesEqual(m, res.bestMove))).toBe(true);

    let tick = 0;
    const controlledClock = () => {
      tick += 1;
      return tick > 35 ? 1000 : tick;
    };
    const timedBot = new IterativeBot({
      timeMs: 500,
      maxDepth: 8,
      clock: controlledClock,
    });
    const timedRes = timedBot.search(pos);
    expect(timedRes.depth).toBeGreaterThanOrEqual(1);
    expect(timedRes.depth).toBeLessThan(8);
    expect(timedRes.score).toBe(plainMinimaxSearch(pos, timedRes.depth).score);
  });

  it('TranspositionTable stores frozen entries, respects depth preference, evicts oldest, and clears', () => {
    const tt = new TranspositionTable(128);
    const key = 0xabcdef123456n;
    const sampleMove = {
      from: sq('c3'),
      path: [sq('d4')],
      captured: [],
      promotes: false,
    };

    tt.store({
      key,
      depth: 3,
      score: 120,
      flag: 'exact',
      bestMove: sampleMove,
    });

    const hit = tt.lookup(key);
    expect(hit).toBeDefined();
    expect(Object.isFrozen(hit)).toBe(true);
    expect(hit?.score).toBe(120);
    expect(tt.hitCount).toBe(1);
    expect(tt.storeCount).toBe(1);

    tt.store({
      key,
      depth: 1,
      score: -50,
      flag: 'lowerbound',
      bestMove: null,
    });
    expect(tt.lookup(key)?.depth).toBe(3);

    for (let i = 1; i <= 140; i++) {
      tt.store({
        key: BigInt(i),
        depth: 1,
        score: i,
        flag: 'exact',
        bestMove: null,
      });
    }
    expect(tt.size).toBe(128);

    tt.clear();
    expect(tt.size).toBe(0);
    expect(tt.hitCount).toBe(0);
    expect(tt.storeCount).toBe(0);
  });

  it('runTournament starts every round from a distinct generated opening', () => {
    const created: RecordingBot[] = [];
    const log: Position[] = [];
    runTournament({
      rules: englishRules,
      playerA: recordingParticipant('A', created, log),
      playerB: recordingParticipant('B', created, log),
      rounds: 4,
      seed: 7,
      openingRandomPlies: 6,
      maxPliesPerGame: 2,
    });

    const firstGameOpenings = created
      .filter((_, index) => index % 4 === 0)
      .map((bot) => bot.firstSeenKey);

    expect(new Set(firstGameOpenings).size).toBe(4);
  });

  it('runTournament plays games from the generated opening rather than the initial position', () => {
    const created: RecordingBot[] = [];
    const log: Position[] = [];
    runTournament({
      rules: englishRules,
      playerA: recordingParticipant('A', created, log),
      playerB: recordingParticipant('B', created, log),
      rounds: 1,
      seed: 7,
      openingRandomPlies: 1,
      maxPliesPerGame: 2,
    });

    expect(log[0].turn).toBe('white');
  });

  it('runTournament runs paired swapped-colour games and stronger bot defeats random bot', () => {
    const result = runTournament({
      rules: ukrainianRules,
      playerA: { name: 'minimax-2', createBot: () => new MinimaxBot({ depth: 2 }) },
      playerB: { name: 'random', createBot: (seed) => new RandomBot(seed) },
      rounds: 2,
      seed: 17,
      openingRandomPlies: 2,
      maxPliesPerGame: 150,
    });

    expect(result.games).toHaveLength(4);
    expect(result.standings[0].name).toBe('minimax-2');
    expect(result.standings[1].name).toBe('random');
    expect(result.standings[0].points + result.standings[1].points).toBe(4);
    expect(result.standings[0].points).toBeGreaterThanOrEqual(3);
  });
});
