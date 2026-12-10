import {
  CoordinateFormat,
  GameStatus,
  Move,
  Position,
  Rules,
} from '../rules/types.js';

export type { CoordinateFormat };

export type PdnResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export interface PdnMoveEntry {
  readonly moveNumber?: number;
  readonly text: string;
  readonly comment?: string;
  readonly line?: number;
  readonly column?: number;
}

/**
 * `moves` is the single canonical ordered list of half-moves with optional comments and source locations.
 */
export interface PdnGame {
  readonly headers: Readonly<Record<string, string>>;
  readonly moves: readonly PdnMoveEntry[];
  readonly result: PdnResult;
}

export interface ReplayedPdnStep {
  readonly plyIndex: number;
  readonly moveText: string;
  readonly move: Move;
  readonly positionAfter: Position;
}

export interface ReplayedPdnGame {
  readonly pdn: PdnGame;
  readonly rules: Rules;
  readonly appliedMoves: readonly Move[];
  readonly steps: readonly ReplayedPdnStep[];
  readonly finalPosition: Position;
  readonly finalStatus: GameStatus;
}
