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
const CLOCK_BUCKET_COUNT = SEARCH_CLOCK_CAP + 2;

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
  private readonly kingClockKeys: readonly bigint[];
  private readonly endgameClockKeys: readonly bigint[];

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

    const kingKeys: bigint[] = [];
    const endgameKeys: bigint[] = [];
    for (let b = 0; b < CLOCK_BUCKET_COUNT; b++) {
      kingKeys.push(rng.next());
      endgameKeys.push(rng.next());
    }

    this.pieceKeys = Object.freeze(keys);
    this.blackTurnKey = rng.next();
    this.kingClockKeys = Object.freeze(kingKeys);
    this.endgameClockKeys = Object.freeze(endgameKeys);
  }

  getPieceKey(sq: Square, piece: Piece): bigint {
    const pIdx = pieceToIndex(piece);
    return this.pieceKeys[sq][pIdx];
  }

  getKingClockKey(bucket: number): bigint {
    return this.kingClockKeys[bucket];
  }

  getEndgameClockKey(bucket: number): bigint {
    return this.endgameClockKeys[bucket];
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

export function clockDistanceBucket(remainingHalfMoves: number | null): number {
  if (remainingHalfMoves === null) {
    return SEARCH_CLOCK_CAP + 1;
  }
  if (remainingHalfMoves <= 0) {
    return 0;
  }
  return Math.min(remainingHalfMoves, SEARCH_CLOCK_CAP);
}

export function computeSearchKey(
  repetitionKey: bigint,
  kingRemainingHalfMoves: number,
  endgameRemainingHalfMoves: number | null,
  table: ZobristTable = defaultZobristTable,
): bigint {
  const kingBucket = clockDistanceBucket(kingRemainingHalfMoves);
  const endgameBucket = clockDistanceBucket(endgameRemainingHalfMoves);
  return (
    repetitionKey ^
    table.getKingClockKey(kingBucket) ^
    table.getEndgameClockKey(endgameBucket)
  );
}
