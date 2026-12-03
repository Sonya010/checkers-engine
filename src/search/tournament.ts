import { Game } from '../rules/game.js';
import { createInitialPosition } from '../rules/position.js';
import { GameStatus, Position, Rules } from '../rules/types.js';
import { RandomBot } from './random-bot.js';
import {
  Bot,
  TournamentGameRecord,
  TournamentOptions,
  TournamentResult,
  TournamentStandings,
} from './types.js';

const DEFAULT_TOURNAMENT_SEED = 1;
const DEFAULT_OPENING_RANDOM_PLIES = 4;
const DEFAULT_MAX_PLIES_PER_GAME = 200;

export function generateOpeningPosition(
  rules: Rules,
  randomPlies: number,
  seed: number,
): Position {
  const bot = new RandomBot(seed);
  let position = createInitialPosition(rules);

  for (let i = 0; i < randomPlies; i++) {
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

function playSingleTournamentGame(
  opening: Position,
  whiteBot: Bot,
  blackBot: Bot,
  maxPlies: number,
): { readonly status: GameStatus; readonly plies: number } {
  const game = new Game(opening);
  let plies = 0;

  while (game.status().kind === 'ongoing' && plies < maxPlies) {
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

  return { status: finalStatus, plies };
}

export function runTournament(options: TournamentOptions): TournamentResult {
  const rounds = Math.max(1, options.rounds);
  const baseSeed = options.seed ?? DEFAULT_TOURNAMENT_SEED;
  const openingRandomPlies =
    options.openingRandomPlies ?? DEFAULT_OPENING_RANDOM_PLIES;
  const maxPlies = options.maxPliesPerGame ?? DEFAULT_MAX_PLIES_PER_GAME;

  const games: TournamentGameRecord[] = [];
  let winsA = 0;
  let drawsA = 0;
  let lossesA = 0;

  for (let round = 1; round <= rounds; round++) {
    const opening = generateOpeningPosition(
      options.rules,
      openingRandomPlies,
      baseSeed + round * 97,
    );

    const gameSeed = baseSeed + round * 1009;

    const first = playSingleTournamentGame(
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

    const second = playSingleTournamentGame(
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
