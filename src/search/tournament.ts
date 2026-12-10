import { Game } from '../rules/game.js';
import { createInitialPosition } from '../rules/position.js';
import { GameStatus, Position, Rules } from '../rules/types.js';
import {
  assertNonNegativeInteger,
  assertPositiveInteger,
  assertSafeInteger,
} from './config.js';
import { RandomBot } from './random-bot.js';
import {
  Bot,
  TournamentGameRecord,
  TournamentOptions,
  TournamentResult,
  TournamentStandings,
} from './types.js';

export const DEFAULT_MAX_PLIES_PER_GAME = 200;
const DEFAULT_TOURNAMENT_SEED = 1;
const DEFAULT_OPENING_RANDOM_PLIES = 4;
const OPENING_SEED_STRIDE = 97;
const GAME_SEED_STRIDE = 1009;

export interface PlayedBotGame {
  readonly game: Game;
  readonly status: GameStatus;
  readonly plies: number;
}

export function generateOpeningPosition(
  rules: Rules,
  randomPlies: number,
  seed: number,
): Position {
  const validPlies = assertNonNegativeInteger(randomPlies, 'randomPlies');
  const validSeed = assertSafeInteger(seed, 'seed');
  const bot = new RandomBot(validSeed);
  let position = createInitialPosition(rules);

  for (let i = 0; i < validPlies; i++) {
    if (position.status().kind !== 'ongoing') {
      break;
    }
    const move = bot.chooseMove(position);
    const nextPos = position.apply(move);
    if (nextPos.status().kind !== 'ongoing') {
      break;
    }
    position = nextPos;
  }

  return position;
}

export function playBotGame(
  startingPositionOrRules: Position | Rules,
  whiteBot: Bot,
  blackBot: Bot,
  maxPlies: number = DEFAULT_MAX_PLIES_PER_GAME,
): PlayedBotGame {
  const validMaxPlies = assertPositiveInteger(maxPlies, 'maxPlies');
  const game = new Game(startingPositionOrRules);
  let plies = 0;

  while (game.status().kind === 'ongoing' && plies < validMaxPlies) {
    const activeBot = game.position.turn === 'white' ? whiteBot : blackBot;
    const chosenMove = activeBot.chooseMove(game.position);
    game.play(chosenMove);
    plies++;
  }

  const currentStatus = game.status();
  const finalStatus: GameStatus =
    currentStatus.kind === 'ongoing'
      ? Object.freeze({ kind: 'draw', reason: 'max-plies-exceeded' })
      : currentStatus;

  return Object.freeze({ game, status: finalStatus, plies });
}

export function runTournament(options: TournamentOptions): TournamentResult {
  const rounds = assertPositiveInteger(options.rounds, 'rounds');
  const baseSeed = assertSafeInteger(
    options.seed ?? DEFAULT_TOURNAMENT_SEED,
    'seed',
  );
  const openingRandomPlies = assertNonNegativeInteger(
    options.openingRandomPlies ?? DEFAULT_OPENING_RANDOM_PLIES,
    'openingRandomPlies',
  );
  const maxPlies = assertPositiveInteger(
    options.maxPliesPerGame ?? DEFAULT_MAX_PLIES_PER_GAME,
    'maxPliesPerGame',
  );

  const games: TournamentGameRecord[] = [];
  let winsA = 0;
  let drawsA = 0;
  let lossesA = 0;

  for (let round = 1; round <= rounds; round++) {
    const opening = generateOpeningPosition(
      options.rules,
      openingRandomPlies,
      baseSeed + round * OPENING_SEED_STRIDE,
    );

    const gameSeed = baseSeed + round * GAME_SEED_STRIDE;

    const first = playBotGame(
      opening,
      options.playerA.createBot(gameSeed),
      options.playerB.createBot(gameSeed + 1),
      maxPlies,
    );
    games.push(
      Object.freeze({
        round,
        whiteName: options.playerA.name,
        blackName: options.playerB.name,
        status: first.status,
        plies: first.plies,
      }),
    );

    if (first.status.kind === 'win') {
      if (first.status.winner === 'white') {
        winsA++;
      } else {
        lossesA++;
      }
    } else {
      drawsA++;
    }

    const second = playBotGame(
      opening,
      options.playerB.createBot(gameSeed + 2),
      options.playerA.createBot(gameSeed + 3),
      maxPlies,
    );
    games.push(
      Object.freeze({
        round,
        whiteName: options.playerB.name,
        blackName: options.playerA.name,
        status: second.status,
        plies: second.plies,
      }),
    );

    if (second.status.kind === 'win') {
      if (second.status.winner === 'black') {
        winsA++;
      } else {
        lossesA++;
      }
    } else {
      drawsA++;
    }
  }

  const standingsA: TournamentStandings = Object.freeze({
    name: options.playerA.name,
    wins: winsA,
    draws: drawsA,
    losses: lossesA,
    points: winsA + drawsA * 0.5,
  });

  const standingsB: TournamentStandings = Object.freeze({
    name: options.playerB.name,
    wins: lossesA,
    draws: drawsA,
    losses: winsA,
    points: lossesA + drawsA * 0.5,
  });

  return Object.freeze({
    rules: options.rules,
    games: Object.freeze(games),
    standings: Object.freeze([standingsA, standingsB] as const),
  });
}
