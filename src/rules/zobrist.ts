import { MAX_SQUARE_COUNT } from './board.js';
import { Color, Piece, Square } from './types.js';

class SplitMix64 {
  private state: bigint;

  constructor(seed: bigint = 0x123456789abcdef0n) {
    this.state = seed;
  }

  next(): bigint {
    this.state = (this.state + 0x9e3779b97f4a7c15n) & 0xffffffffffffffffn;
    let z = this.state;
    z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & 0xffffffffffffffffn;
    z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & 0xffffffffffffffffn;
    return (z ^ (z >> 31n)) & 0xffffffffffffffffn;
  }
}

const PIECE_INDEX_WHITE_MAN = 0;
const PIECE_INDEX_WHITE_KING = 1;
const PIECE_INDEX_BLACK_MAN = 2;
const PIECE_INDEX_BLACK_KING = 3;
const PIECE_KIND_COUNT = 4;

export const SEARCH_CLOCK_CAP = 20;
const INITIAL_CLOCK_KEY_COUNT = SEARCH_CLOCK_CAP + 1;

export interface ZobristTable {
  readonly pieceKeys: readonly (readonly bigint[])[];
  readonly blackTurnKey: bigint;
  getPieceKey(sq: Square, piece: Piece): bigint;
  getKingClockKey(bucket: number): bigint;
  getEndgameClockKey(bucket: number): bigint;
}

function pieceToIndex(piece: Piece): number {
  if (piece.color === 'white') {
    return piece.kind === 'man' ? PIECE_INDEX_WHITE_MAN : PIECE_INDEX_WHITE_KING;
  }
  return piece.kind === 'man' ? PIECE_INDEX_BLACK_MAN : PIECE_INDEX_BLACK_KING;
}

class ZobristTableImpl implements ZobristTable {
  readonly pieceKeys: readonly (readonly bigint[])[];
  readonly blackTurnKey: bigint;
  readonly #noKingClockKey: bigint;
  readonly #noEndgameClockKey: bigint;
  readonly #kingClockKeys: bigint[] = [];
  readonly #endgameClockKeys: bigint[] = [];
  readonly #kingClockRng: SplitMix64;
  readonly #endgameClockRng: SplitMix64;

  constructor(maxSquares: number = MAX_SQUARE_COUNT) {
    const rng = new SplitMix64(0xfeedfacecafebaben);
    const keys: (readonly bigint[])[] = [];

    for (let sq = 0; sq < maxSquares; sq++) {
      const sqKeys: bigint[] = [];
      for (let p = 0; p < PIECE_KIND_COUNT; p++) {
        sqKeys.push(rng.next());
      }
      keys.push(Object.freeze(sqKeys));
    }

    this.pieceKeys = Object.freeze(keys);
    this.blackTurnKey = rng.next();
    this.#noKingClockKey = rng.next();
    this.#noEndgameClockKey = rng.next();
    this.#kingClockRng = new SplitMix64(rng.next());
    this.#endgameClockRng = new SplitMix64(rng.next());

    for (let b = 0; b < INITIAL_CLOCK_KEY_COUNT; b++) {
      this.#kingClockKeys.push(this.#kingClockRng.next());
      this.#endgameClockKeys.push(this.#endgameClockRng.next());
    }
  }

  getPieceKey(sq: Square, piece: Piece): bigint {
    const pIdx = pieceToIndex(piece);
    return this.pieceKeys[sq][pIdx];
  }

  getKingClockKey(bucket: number): bigint {
    if (bucket < 0) {
      return this.#noKingClockKey;
    }
    while (this.#kingClockKeys.length <= bucket) {
      this.#kingClockKeys.push(this.#kingClockRng.next());
    }
    return this.#kingClockKeys[bucket];
  }

  getEndgameClockKey(bucket: number): bigint {
    if (bucket < 0) {
      return this.#noEndgameClockKey;
    }
    while (this.#endgameClockKeys.length <= bucket) {
      this.#endgameClockKeys.push(this.#endgameClockRng.next());
    }
    return this.#endgameClockKeys[bucket];
  }
}

export const defaultZobristTable: ZobristTable = new ZobristTableImpl(
  MAX_SQUARE_COUNT,
);

export function computePositionKey(
  pieces: readonly (Piece | null)[],
  turn: Color,
  table: ZobristTable = defaultZobristTable,
): bigint {
  let key = 0n;
  for (let sq = 0; sq < pieces.length; sq++) {
    const piece = pieces[sq];
    if (piece !== null) {
      key ^= table.getPieceKey(sq, piece);
    }
  }
  if (turn === 'black') {
    key ^= table.blackTurnKey;
  }
  return key;
}

export function clockDistanceBucket(
  remainingHalfMoves: number | null,
  cap: number = SEARCH_CLOCK_CAP,
): number {
  if (!Number.isInteger(cap) || cap < 1) {
    throw new RangeError(
      `Search clock cap must be a positive integer, got ${cap}`,
    );
  }
  if (remainingHalfMoves === null) {
    return -1;
  }
  if (remainingHalfMoves <= 0) {
    return 0;
  }
  return Math.min(remainingHalfMoves, cap);
}

export function computeSearchKey(
  repetitionKey: bigint,
  kingRemainingHalfMoves: number,
  endgameRemainingHalfMoves: number | null,
  table: ZobristTable = defaultZobristTable,
  cap: number = SEARCH_CLOCK_CAP,
): bigint {
  const kingBucket = clockDistanceBucket(kingRemainingHalfMoves, cap);
  const endgameBucket = clockDistanceBucket(endgameRemainingHalfMoves, cap);
  return (
    repetitionKey ^
    table.getKingClockKey(kingBucket) ^
    table.getEndgameClockKey(endgameBucket)
  );
}
