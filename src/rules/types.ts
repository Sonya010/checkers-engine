export type Color = 'white' | 'black';

export type BoardSize = 8 | 10;

export type Square = number;

export type Direction = 0 | 1 | 2 | 3;

export type PieceKind = 'man' | 'king';

export interface SquareCoords {
  readonly row: number;
  readonly col: number;
}

export interface Piece {
  readonly color: Color;
  readonly kind: PieceKind;
}

/**
 * Limits are expressed in full moves by each side; a draw triggers after twice as many half-moves.
 */
export interface EndgameDrawConfig {
  readonly enabled: boolean;
  readonly singleKingVsOneKingLimit: number;
  readonly singleKingVsTwoOrFewerLimit: number;
  readonly singleKingVsThreeLimit?: number;
}

/**
 * Move limits are expressed in full moves by each side (1 move = 2 half-moves).
 */
export interface DrawRules {
  readonly occurrencesForDraw: number;
  readonly kingMovesWithoutCaptureLimit: number;
  readonly endgame?: EndgameDrawConfig;
}

export type VariantId = 'ukrainian' | 'english' | 'international';

export type CaptureChoice = 'any' | 'maximum';

export type PromotionDuringCapture =
  | 'continue-as-king'
  | 'ends-move'
  | 'stay-man-if-continues';

export interface Rules {
  readonly id: VariantId;
  readonly boardSize: BoardSize;
  readonly firstMover: Color;
  readonly menCaptureBackward: boolean;
  readonly kingsFly: boolean;
  readonly captureChoice: CaptureChoice;
  readonly promotionDuringCapture: PromotionDuringCapture;
  readonly draw: DrawRules;
}

/**
 * `path` lists landing squares after `from` in order; for captures, `path.length === captured.length`.
 */
export interface Move {
  readonly from: Square;
  readonly path: readonly Square[];
  readonly captured: readonly Square[];
  readonly promotes: boolean;
}

export type DrawReason =
  | 'repetition'
  | 'king-moves-limit'
  | 'endgame-limit'
  | 'max-plies-exceeded';

export type GameStatus =
  | { readonly kind: 'ongoing' }
  | { readonly kind: 'win'; readonly winner: Color }
  | { readonly kind: 'draw'; readonly reason: DrawReason };

export interface MaterialCount {
  readonly whiteMen: number;
  readonly whiteKings: number;
  readonly blackMen: number;
  readonly blackKings: number;
  readonly whiteTotal: number;
  readonly blackTotal: number;
}

/**
 * `repetitionKey` (aliased by `key`) hashes pieces and side to move; `searchKey` also incorporates draw-clock proximity to limits.
 */
export interface Position {
  readonly rules: Rules;
  readonly turn: Color;
  readonly key: bigint;
  readonly repetitionKey: bigint;
  readonly searchKey: bigint;
  readonly kingMoveHalfMoves: number;
  readonly endgameHalfMoves: number;
  pieceAt(sq: Square): Piece | null;
  legalMoves(): readonly Move[];
  apply(move: Move): Position;
  status(): GameStatus;
}
