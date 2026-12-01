import { getBoardGeometry } from './board.js';
import { IllegalMoveError, InvalidPositionError } from './errors.js';
import { MoveGenerator, movesEqual } from './move-generator.js';
import {
  Color,
  DrawReason,
  DrawRules,
  GameStatus,
  MaterialCount,
  Move,
  Piece,
  Position,
  Rules,
  Square,
} from './types.js';
import {
  computePositionKey,
  computeSearchKey,
  defaultZobristTable,
} from './zobrist.js';

export function oppositeColor(color: Color): Color {
  return color === 'white' ? 'black' : 'white';
}

export interface CustomPositionOptions {
  readonly rules: Rules;
  readonly pieces: ReadonlyMap<Square, Piece> | readonly (Piece | null)[];
  readonly turn?: Color;
  readonly kingMoveHalfMoves?: number;
  readonly endgameHalfMoves?: number;
}

interface PositionInit {
  readonly rules: Rules;
  readonly pieces: readonly (Piece | null)[];
  readonly turn: Color;
  readonly kingMoveHalfMoves: number;
  readonly endgameHalfMoves: number;
  readonly repetitionKey?: bigint;
  readonly generator?: MoveGenerator;
}

const WHITE_MAN: Piece = Object.freeze({ color: 'white', kind: 'man' });
const WHITE_KING: Piece = Object.freeze({ color: 'white', kind: 'king' });
const BLACK_MAN: Piece = Object.freeze({ color: 'black', kind: 'man' });
const BLACK_KING: Piece = Object.freeze({ color: 'black', kind: 'king' });

function canonicalPiece(piece: Piece): Piece {
  if (piece.color === 'white') {
    return piece.kind === 'man' ? WHITE_MAN : WHITE_KING;
  }
  return piece.kind === 'man' ? BLACK_MAN : BLACK_KING;
}

function isPiecesArray(
  pieces: ReadonlyMap<Square, Piece> | readonly (Piece | null)[],
): pieces is readonly (Piece | null)[] {
  return Array.isArray(pieces);
}

export function countMaterial(pieces: readonly (Piece | null)[]): MaterialCount {
  let whiteMen = 0;
  let whiteKings = 0;
  let blackMen = 0;
  let blackKings = 0;

  for (let sq = 0; sq < pieces.length; sq++) {
    const p = pieces[sq];
    if (p === null) {
      continue;
    }
    if (p.color === 'white') {
      if (p.kind === 'man') {
        whiteMen++;
      } else {
        whiteKings++;
      }
    } else if (p.kind === 'man') {
      blackMen++;
    } else {
      blackKings++;
    }
  }

  return Object.freeze({
    whiteMen,
    whiteKings,
    blackMen,
    blackKings,
    whiteTotal: whiteMen + whiteKings,
    blackTotal: blackMen + blackKings,
  });
}

export function resolveEndgameHalfMovesLimit(
  material: MaterialCount,
  drawRules: DrawRules,
): number | null {
  const endgame = drawRules.endgame;
  if (!endgame || !endgame.enabled) {
    return null;
  }

  const whiteIsLoneKing = material.whiteKings === 1 && material.whiteMen === 0;
  const blackIsLoneKing = material.blackKings === 1 && material.blackMen === 0;

  if (whiteIsLoneKing && blackIsLoneKing) {
    return endgame.singleKingVsOneKingLimit * 2;
  }

  if (whiteIsLoneKing && material.blackKings >= 1 && material.blackTotal <= 2) {
    return endgame.singleKingVsTwoOrFewerLimit * 2;
  }

  if (blackIsLoneKing && material.whiteKings >= 1 && material.whiteTotal <= 2) {
    return endgame.singleKingVsTwoOrFewerLimit * 2;
  }

  if (endgame.singleKingVsThreeLimit !== undefined) {
    if (whiteIsLoneKing && material.blackKings >= 1 && material.blackTotal === 3) {
      return endgame.singleKingVsThreeLimit * 2;
    }
    if (blackIsLoneKing && material.whiteKings >= 1 && material.whiteTotal === 3) {
      return endgame.singleKingVsThreeLimit * 2;
    }
  }

  return null;
}

export function resolveDrawReason(
  material: MaterialCount,
  kingMoveHalfMoves: number,
  endgameHalfMoves: number,
  drawRules: DrawRules,
): DrawReason | null {
  const kingLimitHalfMoves = drawRules.kingMovesWithoutCaptureLimit * 2;
  if (kingMoveHalfMoves >= kingLimitHalfMoves) {
    return 'king-moves-limit';
  }

  const endgameLimitHalfMoves = resolveEndgameHalfMovesLimit(
    material,
    drawRules,
  );
  if (
    endgameLimitHalfMoves !== null &&
    endgameHalfMoves >= endgameLimitHalfMoves
  ) {
    return 'endgame-limit';
  }

  return null;
}

class PositionImpl implements Position {
  readonly rules: Rules;
  readonly turn: Color;
  readonly repetitionKey: bigint;
  readonly searchKey: bigint;
  readonly kingMoveHalfMoves: number;
  readonly endgameHalfMoves: number;

  private readonly pieces: readonly (Piece | null)[];
  private readonly materialSummary: MaterialCount;
  private readonly generator: MoveGenerator;
  private cachedLegalMoves: readonly Move[] | null = null;
  private cachedStatus: GameStatus | null = null;

  constructor(init: PositionInit) {
    this.rules = init.rules;
    this.pieces = Object.freeze(
      init.pieces.map((p) => (p === null ? null : canonicalPiece(p))),
    );
    this.turn = init.turn;
    this.kingMoveHalfMoves = init.kingMoveHalfMoves;
    this.endgameHalfMoves = init.endgameHalfMoves;
    this.repetitionKey =
      init.repetitionKey ??
      computePositionKey(this.pieces, init.turn, defaultZobristTable);
    this.materialSummary = countMaterial(this.pieces);
    this.generator = init.generator ?? new MoveGenerator(init.rules);

    const kingLimitHalfMoves = init.rules.draw.kingMovesWithoutCaptureLimit * 2;
    const kingRemaining = kingLimitHalfMoves - init.kingMoveHalfMoves;
    const endgameLimitHalfMoves = resolveEndgameHalfMovesLimit(
      this.materialSummary,
      init.rules.draw,
    );
    const endgameRemaining =
      endgameLimitHalfMoves === null
        ? null
        : endgameLimitHalfMoves - init.endgameHalfMoves;

    this.searchKey = computeSearchKey(
      this.repetitionKey,
      kingRemaining,
      endgameRemaining,
      defaultZobristTable,
    );
  }

  get key(): bigint {
    return this.repetitionKey;
  }

  pieceAt(sq: Square): Piece | null {
    if (sq < 0 || sq >= this.pieces.length) {
      return null;
    }
    return this.pieces[sq];
  }

  legalMoves(): readonly Move[] {
    if (this.cachedLegalMoves === null) {
      const drawReason = resolveDrawReason(
        this.materialSummary,
        this.kingMoveHalfMoves,
        this.endgameHalfMoves,
        this.rules.draw,
      );
      if (drawReason !== null) {
        this.cachedLegalMoves = Object.freeze([]);
      } else {
        this.cachedLegalMoves = this.generator.generateLegalMoves(
          this.pieces,
          this.turn,
        );
      }
    }
    return this.cachedLegalMoves;
  }

  apply(move: Move): Position {
    const legal = this.legalMoves();
    let matchedMove: Move | null = null;

    for (let i = 0; i < legal.length; i++) {
      if (movesEqual(legal[i], move)) {
        matchedMove = legal[i];
        break;
      }
    }

    if (matchedMove === null) {
      throw new IllegalMoveError(
        `Move from ${move.from} via [${move.path.join(', ')}] is not legal in current position`,
      );
    }

    const movingPiece = this.pieces[matchedMove.from]!;
    const nextPieces: (Piece | null)[] = [...this.pieces];
    let nextRepetitionKey = this.repetitionKey;

    nextPieces[matchedMove.from] = null;
    nextRepetitionKey ^= defaultZobristTable.getPieceKey(
      matchedMove.from,
      movingPiece,
    );

    for (let c = 0; c < matchedMove.captured.length; c++) {
      const capSq = matchedMove.captured[c];
      const capPiece = nextPieces[capSq]!;
      nextRepetitionKey ^= defaultZobristTable.getPieceKey(capSq, capPiece);
      nextPieces[capSq] = null;
    }

    const finalSq = matchedMove.path[matchedMove.path.length - 1];
    const landedPiece = canonicalPiece({
      color: movingPiece.color,
      kind: matchedMove.promotes ? 'king' : movingPiece.kind,
    });

    nextPieces[finalSq] = landedPiece;
    nextRepetitionKey ^= defaultZobristTable.getPieceKey(finalSq, landedPiece);

    const nextTurn = oppositeColor(this.turn);
    nextRepetitionKey ^= defaultZobristTable.blackTurnKey;

    const isKingMoveOnly =
      movingPiece.kind === 'king' &&
      matchedMove.captured.length === 0 &&
      !matchedMove.promotes;

    const nextKingMoveHalfMoves = isKingMoveOnly
      ? this.kingMoveHalfMoves + 1
      : 0;

    const wasEndgame =
      resolveEndgameHalfMovesLimit(this.materialSummary, this.rules.draw) !==
      null;
    const nextEndgameHalfMoves =
      wasEndgame && matchedMove.captured.length === 0 && !matchedMove.promotes
        ? this.endgameHalfMoves + 1
        : 0;

    return new PositionImpl({
      rules: this.rules,
      pieces: nextPieces,
      turn: nextTurn,
      kingMoveHalfMoves: nextKingMoveHalfMoves,
      endgameHalfMoves: nextEndgameHalfMoves,
      repetitionKey: nextRepetitionKey,
      generator: this.generator,
    });
  }

  status(): GameStatus {
    if (this.cachedStatus !== null) {
      return this.cachedStatus;
    }

    const drawReason = resolveDrawReason(
      this.materialSummary,
      this.kingMoveHalfMoves,
      this.endgameHalfMoves,
      this.rules.draw,
    );
    if (drawReason !== null) {
      this.cachedStatus = Object.freeze({
        kind: 'draw' as const,
        reason: drawReason,
      });
      return this.cachedStatus;
    }

    if (this.legalMoves().length === 0) {
      this.cachedStatus = Object.freeze({
        kind: 'win' as const,
        winner: oppositeColor(this.turn),
      });
      return this.cachedStatus;
    }

    this.cachedStatus = Object.freeze({ kind: 'ongoing' as const });
    return this.cachedStatus;
  }
}

export function createInitialPosition(rules: Rules): Position {
  const geometry = getBoardGeometry(rules.boardSize);
  const pieces: (Piece | null)[] = Array.from(
    { length: geometry.squareCount },
    () => null,
  );

  for (let sq = 0; sq < geometry.piecesPerPlayer; sq++) {
    pieces[sq] = BLACK_MAN;
  }

  for (
    let sq = geometry.squareCount - geometry.piecesPerPlayer;
    sq < geometry.squareCount;
    sq++
  ) {
    pieces[sq] = WHITE_MAN;
  }

  return new PositionImpl({
    rules,
    pieces,
    turn: rules.firstMover,
    kingMoveHalfMoves: 0,
    endgameHalfMoves: 0,
  });
}

export function createCustomPosition(options: CustomPositionOptions): Position {
  const geometry = getBoardGeometry(options.rules.boardSize);
  const kingMoveHalfMoves = options.kingMoveHalfMoves ?? 0;
  const endgameHalfMoves = options.endgameHalfMoves ?? 0;

  if (!Number.isInteger(kingMoveHalfMoves) || kingMoveHalfMoves < 0) {
    throw new InvalidPositionError(
      `kingMoveHalfMoves must be a non-negative integer, got ${kingMoveHalfMoves}`,
    );
  }
  if (!Number.isInteger(endgameHalfMoves) || endgameHalfMoves < 0) {
    throw new InvalidPositionError(
      `endgameHalfMoves must be a non-negative integer, got ${endgameHalfMoves}`,
    );
  }

  const piecesArr: (Piece | null)[] = Array.from(
    { length: geometry.squareCount },
    () => null,
  );

  if (isPiecesArray(options.pieces)) {
    if (options.pieces.length !== geometry.squareCount) {
      throw new InvalidPositionError(
        `Custom pieces array length ${options.pieces.length} does not match ${geometry.squareCount}`,
      );
    }
    for (let sq = 0; sq < geometry.squareCount; sq++) {
      const piece = options.pieces[sq];
      if (piece !== null) {
        validatePiecePlacement(geometry, sq, piece);
        piecesArr[sq] = canonicalPiece(piece);
      }
    }
  } else {
    for (const [sq, piece] of options.pieces.entries()) {
      if (!Number.isInteger(sq) || sq < 0 || sq >= geometry.squareCount) {
        throw new InvalidPositionError(`Square index ${sq} is out of bounds`);
      }
      validatePiecePlacement(geometry, sq, piece);
      piecesArr[sq] = canonicalPiece(piece);
    }
  }

  return new PositionImpl({
    rules: options.rules,
    pieces: piecesArr,
    turn: options.turn ?? options.rules.firstMover,
    kingMoveHalfMoves,
    endgameHalfMoves,
  });
}

function validatePiecePlacement(
  geometry: ReturnType<typeof getBoardGeometry>,
  sq: Square,
  piece: Piece,
): void {
  if (piece.kind === 'man' && geometry.isPromotionSquare(sq, piece.color)) {
    throw new InvalidPositionError(
      `A ${piece.color} man cannot be placed on its promotion square ${sq}`,
    );
  }
}
