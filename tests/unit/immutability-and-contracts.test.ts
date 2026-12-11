import { describe, expect, it } from 'vitest';
import {
  BoardBuilder,
  createCustomPosition,
  createEvaluationWeights,
  createInitialPosition,
  DEFAULT_EVALUATION_WEIGHTS,
  englishRules,
  Game,
  internationalRules,
  IterativeBot,
  MinimaxBot,
  parsePdn,
  playBotGame,
  RandomBot,
  replayPdn,
  runTournament,
  ukrainianRules,
} from '../../src/index.js';
import type { Position } from '../../src/index.js';

function writeIsRefused(target: object, field: string): boolean {
  return !Reflect.set(target, field, undefined);
}

function ownFields(target: object): string[] {
  return Object.keys(target);
}

function fieldsHoldingWritableObjects(target: object): string[] {
  return ownFields(target).filter((field) => {
    const held: unknown = Reflect.get(target, field);
    return typeof held === 'object' && held !== null && !Object.isFrozen(held);
  });
}

function assertDeeplyFrozenObject(target: object, visited = new Set<object>()): void {
  if (visited.has(target)) {
    return;
  }
  visited.add(target);

  expect(Object.isFrozen(target)).toBe(true);
  const acceptedWrites = ownFields(target).filter(
    (field) => !writeIsRefused(target, field),
  );
  expect(acceptedWrites).toEqual([]);
  expect(fieldsHoldingWritableObjects(target)).toEqual([]);

  for (const field of ownFields(target)) {
    const value: unknown = Reflect.get(target, field);
    if (typeof value === 'object' && value !== null) {
      assertDeeplyFrozenObject(value, visited);
    }
  }
}

function positionsFromEveryEntry(): [string, Position][] {
  const start = createInitialPosition(ukrainianRules);
  const handBuiltRules = {
    ...englishRules,
    draw: {
      ...englishRules.draw,
      endgame: {
        enabled: true,
        singleKingVsOneKingLimit: 5,
        singleKingVsTwoOrFewerLimit: 5,
      },
    },
  };
  return [
    ['createInitialPosition', start],
    [
      'createCustomPosition',
      createCustomPosition({ rules: handBuiltRules, pieces: new Map() }),
    ],
    ['BoardBuilder', new BoardBuilder(handBuiltRules).build()],
    ['Position.apply', start.apply(start.legalMoves()[0])],
  ];
}

const EXPECTED_POSITION_OWN_FIELDS = [
  'rules',
  'turn',
  'repetitionKey',
  'searchKey',
  'kingMoveHalfMoves',
  'endgameHalfMoves',
].sort();

describe('Public API immutability and structural contracts', () => {
  it.each(positionsFromEveryEntry())(
    'freezes Position and all nested objects returned by %s with exact own fields',
    (_entry, position) => {
      assertDeeplyFrozenObject(position);
      expect(ownFields(position).sort()).toEqual(EXPECTED_POSITION_OWN_FIELDS);
    },
  );

  it('freezes SearchResult and SearchStats returned by MinimaxBot and IterativeBot', () => {
    const start = createInitialPosition(englishRules);
    assertDeeplyFrozenObject(new MinimaxBot({ depth: 2 }).search(start));
    assertDeeplyFrozenObject(
      new IterativeBot({ timeMs: 500, maxDepth: 2 }).search(start),
    );
  });

  it('freezes Game entries, moves, held positions, statuses, and legal moves', () => {
    const game = new Game(englishRules);
    const firstMove = game.position.legalMoves()[0];
    assertDeeplyFrozenObject(game.position.status());
    assertDeeplyFrozenObject(firstMove);

    game.play(firstMove);
    assertDeeplyFrozenObject(game.entries);
    assertDeeplyFrozenObject(game.moves);
    assertDeeplyFrozenObject(game.position);
  });

  it('freezes PDN parse, replay, tournament, weights, and built-in Rules objects', () => {
    const pdn = parsePdn('[Rules "ukrainian"]\n\n1. c3-d4 b6-a5 *');
    assertDeeplyFrozenObject(pdn);

    const replayed = replayPdn(pdn);
    assertDeeplyFrozenObject(replayed);

    const tourney = runTournament({
      rules: englishRules,
      playerA: { name: 'a', createBot: (s) => new RandomBot(s) },
      playerB: { name: 'b', createBot: (s) => new RandomBot(s) },
      rounds: 1,
      seed: 1,
      openingRandomPlies: 2,
      maxPliesPerGame: 2,
    });
    assertDeeplyFrozenObject(tourney);

    const played = playBotGame(
      englishRules,
      new RandomBot(1),
      new RandomBot(2),
      2,
    );
    expect(Object.isFrozen(played)).toBe(true);
    assertDeeplyFrozenObject(played.status);
    assertDeeplyFrozenObject(played.game.position);

    assertDeeplyFrozenObject(DEFAULT_EVALUATION_WEIGHTS);
    assertDeeplyFrozenObject(createEvaluationWeights({ manValue: 110 }));
    assertDeeplyFrozenObject(ukrainianRules);
    assertDeeplyFrozenObject(englishRules);
    assertDeeplyFrozenObject(internationalRules);
  });
});
