import { GameStatus, Move, Position, Rules } from '../rules/types.js';

export const DEFAULT_SEARCH_DEPTH = 4;
export const DEFAULT_TT_MAX_ENTRIES = 100000;
export const DEFAULT_QUIESCENCE_MAX_DEPTH = 8;

export interface Bot {
  chooseMove(position: Position): Move;
}

/**
 * Positive weights scored in centipawn-like units (1 man = 100 by default).
 */
export interface EvaluationWeights {
  readonly manValue: number;
  readonly kingValue: number;
  readonly advancementWeight: number;
  readonly centerWeight: number;
  readonly backRankWeight: number;
  readonly edgePenalty: number;
  readonly mainDiagonalKingBonus: number;
  readonly mobilityWeight: number;
  readonly supportWeight: number;
  readonly tempoBonus: number;
}

export interface SearchStats {
  nodesVisited: number;
  quiescenceNodes: number;
  cutoffs: number;
  ttHits: number;
  ttStores: number;
  elapsedMs: number;
}

/**
 * `score` is evaluated from the perspective of `position.turn`; `depth` is the completed search depth in half-moves.
 */
export interface SearchResult {
  readonly bestMove: Move;
  readonly score: number;
  readonly depth: number;
  readonly stats: SearchStats;
}

export interface MinimaxBotOptions {
  readonly depth: number;
  readonly useMoveOrdering?: boolean;
  readonly useTranspositionTable?: boolean;
  readonly useQuiescence?: boolean;
  readonly quiescenceMaxDepth?: number;
  readonly ttMaxEntries?: number;
  readonly weights?: Partial<EvaluationWeights>;
}

/**
 * `timeMs` limits total search duration; `clock` may be injected for deterministic testing.
 */
export interface IterativeBotOptions {
  readonly timeMs: number;
  readonly maxDepth?: number;
  readonly useMoveOrdering?: boolean;
  readonly useTranspositionTable?: boolean;
  readonly useQuiescence?: boolean;
  readonly quiescenceMaxDepth?: number;
  readonly ttMaxEntries?: number;
  readonly weights?: Partial<EvaluationWeights>;
  readonly clock?: () => number;
}

export interface RandomBotOptions {
  readonly seed?: number;
}

export interface TournamentParticipant {
  readonly name: string;
  readonly createBot: (seed: number) => Bot;
}

/**
 * Each round plays two games from the same opening with swapped colours.
 */
export interface TournamentOptions {
  readonly rules: Rules;
  readonly playerA: TournamentParticipant;
  readonly playerB: TournamentParticipant;
  readonly rounds: number;
  readonly seed?: number;
  readonly openingRandomPlies?: number;
  readonly maxPliesPerGame?: number;
}

export interface TournamentGameRecord {
  readonly round: number;
  readonly whiteName: string;
  readonly blackName: string;
  readonly status: GameStatus;
  readonly plies: number;
}

export interface TournamentStandings {
  readonly name: string;
  readonly wins: number;
  readonly draws: number;
  readonly losses: number;
  readonly points: number;
}

export interface TournamentResult {
  readonly rules: Rules;
  readonly games: readonly TournamentGameRecord[];
  readonly standings: readonly [TournamentStandings, TournamentStandings];
}
