import { getBoardGeometry } from './board.js';
import { IllegalMoveError, InvalidPositionError } from './errors.js';
import { MoveGenerator, movesEqual } from './move-generator.js';
import {
  Color,
  DrawReason,
  DrawRules,
  EndgameDrawConfig,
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
  SEARCH_CLOCK_CAP,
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
  readonly materialSummary?: MaterialCount;
  readonly generator?: MoveGenerator;
}

const WHITE_MAN: Piece = Object.freeze({ color: 'white', kind: 'man' });
const WHITE_KING: Piece = Object.freeze({ color: 'white', kind: 'king' });
const BLACK_MAN: Piece = Object.freeze({ color: 'black', kind: 'man' });
const BLACK_KING: Piece = Object.freeze({ color: 'black', kind: 'king' });
const EMPTY_MOVES: readonly Move[] = Object.freeze([]);
const validatedFrozenRules = new WeakSet<Rules>();

function assertPositiveIntegerRule(value: number, fieldName: string): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new InvalidPositionError(
      `Invalid ${fieldName}: expected a positive integer, got ${value}`,
    );
  }
}

export function validateAndFreezeRules(rules: Rules): Rules {
  if (validatedFrozenRules.has(rules)) {
    return rules;
  }

  if (rules.boardSize !== 8 && rules.boardSize !== 10) {
    throw new InvalidPositionError(
      `Invalid rules.boardSize: expected 8 or 10, got ${String(rules.boardSize)}`,
    );
  }
  if (
    rules.coordinateFormat !== 'algebraic' &&
    rules.coordinateFormat !== 'numeric'
  ) {
    throw new InvalidPositionError(
      `Invalid rules.coordinateFormat: expected 'algebraic' or 'numeric', got ${String(rules.coordinateFormat)}`,
    );
  }
  if (rules.firstMover !== 'white' && rules.firstMover !== 'black') {
    throw new InvalidPositionError(
      `Invalid rules.firstMover: expected 'white' or 'black', got ${String(rules.firstMover)}`,
    );
  }
  if (typeof rules.menCaptureBackward !== 'boolean') {
    throw new InvalidPositionError(
      `Invalid rules.menCaptureBackward: expected boolean`,
    );
  }
  if (typeof rules.kingsFly !== 'boolean') {
    throw new InvalidPositionError(`Invalid rules.kingsFly: expected boolean`);
  }
  if (rules.captureChoice !== 'any' && rules.captureChoice !== 'maximum') {
    throw new InvalidPositionError(
      `Invalid rules.captureChoice: expected 'any' or 'maximum', got ${String(rules.captureChoice)}`,
    );
  }
  if (
    rules.promotionDuringCapture !== 'continue-as-king' &&
    rules.promotionDuringCapture !== 'ends-move' &&
    rules.promotionDuringCapture !== 'stay-man-if-continues'
  ) {
    throw new InvalidPositionError(
      `Invalid rules.promotionDuringCapture: got ${String(rules.promotionDuringCapture)}`,
    );
  }

  assertPositiveIntegerRule(
    rules.draw.occurrencesForDraw,
    'rules.draw.occurrencesForDraw',
  );
  assertPositiveIntegerRule(
    rules.draw.kingMovesWithoutCaptureLimit,
    'rules.draw.kingMovesWithoutCaptureLimit',
  );

  const endgame = rules.draw.endgame;
  if (endgame !== undefined) {
    if (typeof endgame.enabled !== 'boolean') {
      throw new InvalidPositionError(
        'Invalid rules.draw.endgame.enabled: expected boolean',
      );
    }
    if (endgame.enabled) {
      assertPositiveIntegerRule(
        endgame.singleKingVsOneKingLimit,
        'rules.draw.endgame.singleKingVsOneKingLimit',
      );
      assertPositiveIntegerRule(
        endgame.singleKingVsTwoOrFewerLimit,
        'rules.draw.endgame.singleKingVsTwoOrFewerLimit',
      );
      if (endgame.singleKingVsThreeLimit !== undefined) {
        assertPositiveIntegerRule(
          endgame.singleKingVsThreeLimit,
          'rules.draw.endgame.singleKingVsThreeLimit',
        );
      }
      if (
        endgame.threeLimitRequiresThreeKings !== undefined &&
        typeof endgame.threeLimitRequiresThreeKings !== 'boolean'
      ) {
        throw new InvalidPositionError(
          'Invalid rules.draw.endgame.threeLimitRequiresThreeKings: expected boolean',
        );
      }
      if (
        endgame.capturesContinueLimit !== undefined &&
        typeof endgame.capturesContinueLimit !== 'boolean'
      ) {
        throw new InvalidPositionError(
          'Invalid rules.draw.endgame.capturesContinueLimit: expected boolean',
        );
      }
    }
  }

  const alreadyDeepFrozen =
    Object.isFrozen(rules) &&
    Object.isFrozen(rules.draw) &&
    (endgame === undefined || Object.isFrozen(endgame));

  if (alreadyDeepFrozen) {
    validatedFrozenRules.add(rules);
    return rules;
  }

  const frozenEndgame: EndgameDrawConfig | undefined =
    endgame === undefined
      ? undefined
      : Object.freeze({
          enabled: endgame.enabled,
          singleKingVsOneKingLimit: endgame.singleKingVsOneKingLimit,
          singleKingVsTwoOrFewerLimit: endgame.singleKingVsTwoOrFewerLimit,
          ...(endgame.singleKingVsThreeLimit !== undefined
            ? { singleKingVsThreeLimit: endgame.singleKingVsThreeLimit }
            : {}),
          ...(endgame.threeLimitRequiresThreeKings !== undefined
            ? {
                threeLimitRequiresThreeKings:
                  endgame.threeLimitRequiresThreeKings,
              }
            : {}),
          ...(endgame.capturesContinueLimit !== undefined
            ? { capturesContinueLimit: endgame.capturesContinueLimit }
            : {}),
        });

  const frozenDraw: DrawRules = Object.freeze({
    occurrencesForDraw: rules.draw.occurrencesForDraw,
    kingMovesWithoutCaptureLimit: rules.draw.kingMovesWithoutCaptureLimit,
    ...(frozenEndgame !== undefined ? { endgame: frozenEndgame } : {}),
  });

  const frozenRules: Rules = Object.freeze({
    id: rules.id,
    boardSize: rules.boardSize,
    coordinateFormat: rules.coordinateFormat,
    firstMover: rules.firstMover,
    menCaptureBackward: rules.menCaptureBackward,
    kingsFly: rules.kingsFly,
    captureChoice: rules.captureChoice,
    promotionDuringCapture: rules.promotionDuringCapture,
    draw: frozenDraw,
  });

  validatedFrozenRules.add(frozenRules);
  return frozenRules;
}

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
    const minKingsForThree = endgame.threeLimitRequiresThreeKings ? 3 : 1;
    if (
      whiteIsLoneKing &&
      material.blackKings >= minKingsForThree &&
      material.blackTotal === 3
    ) {
      return endgame.singleKingVsThreeLimit * 2;
    }
    if (
      blackIsLoneKing &&
      material.whiteKings >= minKingsForThree &&
      material.whiteTotal === 3
    ) {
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

  readonly #pieces: readonly (Piece | null)[];
  readonly #materialSummary: MaterialCount;
  readonly #generator: MoveGenerator;
  readonly #kingRemainingHalfMoves: number;
  readonly #endgameRemainingHalfMoves: number | null;
  #cachedLegalMoves: readonly Move[] | null = null;
  #cachedStatus: GameStatus | null = null;

  constructor(init: PositionInit) {
    const frozenRules = validateAndFreezeRules(init.rules);
    this.rules = frozenRules;
    this.#pieces = Object.freeze(
      init.pieces.map((p) => (p === null ? null : canonicalPiece(p))),
    );
    this.turn = init.turn;
    this.kingMoveHalfMoves = init.kingMoveHalfMoves;
    this.endgameHalfMoves = init.endgameHalfMoves;
    this.repetitionKey =
      init.repetitionKey ??
      computePositionKey(this.#pieces, init.turn, defaultZobristTable);
    this.#materialSummary = init.materialSummary ?? countMaterial(this.#pieces);
    this.#generator = init.generator ?? new MoveGenerator(frozenRules);

    const kingLimitHalfMoves =
      frozenRules.draw.kingMovesWithoutCaptureLimit * 2;
    this.#kingRemainingHalfMoves = kingLimitHalfMoves - init.kingMoveHalfMoves;
    const endgameLimitHalfMoves = resolveEndgameHalfMovesLimit(
      this.#materialSummary,
      frozenRules.draw,
    );
    this.#endgameRemainingHalfMoves =
      endgameLimitHalfMoves === null
        ? null
        : endgameLimitHalfMoves - init.endgameHalfMoves;

    this.searchKey = computeSearchKey(
      this.repetitionKey,
      this.#kingRemainingHalfMoves,
      this.#endgameRemainingHalfMoves,
      defaultZobristTable,
    );

    Object.freeze(this);
  }

  searchKeyWithCap(cap: number): bigint {
    if (!Number.isInteger(cap) || cap < 1) {
      throw new RangeError(
        `Search clock cap must be a positive integer, got ${cap}`,
      );
    }
    if (cap === SEARCH_CLOCK_CAP) {
      return this.searchKey;
    }
    return computeSearchKey(
      this.repetitionKey,
      this.#kingRemainingHalfMoves,
      this.#endgameRemainingHalfMoves,
      defaultZobristTable,
      cap,
    );
  }

  pieceAt(sq: Square): Piece | null {
    if (!Number.isInteger(sq) || sq < 0 || sq >= this.#pieces.length) {
      return null;
    }
    return this.#pieces[sq];
  }

  legalMoves(): readonly Move[] {
    if (this.#cachedLegalMoves === null) {
      const drawReason = resolveDrawReason(
        this.#materialSummary,
        this.kingMoveHalfMoves,
        this.endgameHalfMoves,
        this.rules.draw,
      );
      if (drawReason !== null) {
        this.#cachedLegalMoves = EMPTY_MOVES;
      } else {
        this.#cachedLegalMoves = this.#generator.generateLegalMoves(
          this.#pieces,
          this.turn,
        );
      }
    }
    return this.#cachedLegalMoves;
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

    const movingPiece = this.#pieces[matchedMove.from];
    if (movingPiece === null) {
      throw new InvalidPositionError(
        `Move from ${matchedMove.from} via [${matchedMove.path.join(', ')}] starts on an empty square`,
      );
    }

    const nextPieces: (Piece | null)[] = [...this.#pieces];
    let nextRepetitionKey = this.repetitionKey;

    nextPieces[matchedMove.from] = null;
    nextRepetitionKey ^= defaultZobristTable.getPieceKey(
      matchedMove.from,
      movingPiece,
    );

    for (let c = 0; c < matchedMove.captured.length; c++) {
      const capSq = matchedMove.captured[c];
      const capPiece = nextPieces[capSq];
      if (capPiece === null) {
        throw new InvalidPositionError(
          `Move from ${matchedMove.from} via [${matchedMove.path.join(', ')}] captures an empty square ${capSq}`,
        );
      }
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

    const nextMaterial = countMaterial(nextPieces);
    const prevEndgameLimit = resolveEndgameHalfMovesLimit(
      this.#materialSummary,
      this.rules.draw,
    );
    const nextEndgameLimit = resolveEndgameHalfMovesLimit(
      nextMaterial,
      this.rules.draw,
    );
    const capturesContinueEndgame =
      this.rules.draw.endgame?.capturesContinueLimit === true;

    let nextEndgameHalfMoves = 0;
    if (prevEndgameLimit !== null && !matchedMove.promotes) {
      if (matchedMove.captured.length === 0) {
        nextEndgameHalfMoves = this.endgameHalfMoves + 1;
      } else if (capturesContinueEndgame && nextEndgameLimit !== null) {
        const prevRemaining = Math.max(
          0,
          prevEndgameLimit - (this.endgameHalfMoves + 1),
        );
        const nextRemaining = Math.min(prevRemaining, nextEndgameLimit);
        nextEndgameHalfMoves = nextEndgameLimit - nextRemaining;
      }
    }

    return new PositionImpl({
      rules: this.rules,
      pieces: nextPieces,
      turn: nextTurn,
      kingMoveHalfMoves: nextKingMoveHalfMoves,
      endgameHalfMoves: nextEndgameHalfMoves,
      repetitionKey: nextRepetitionKey,
      materialSummary: nextMaterial,
      generator: this.#generator,
    });
  }

  status(): GameStatus {
    if (this.#cachedStatus !== null) {
      return this.#cachedStatus;
    }

    const drawReason = resolveDrawReason(
      this.#materialSummary,
      this.kingMoveHalfMoves,
      this.endgameHalfMoves,
      this.rules.draw,
    );
    if (drawReason !== null) {
      const rawMoves = this.#generator.generateLegalMoves(
        this.#pieces,
        this.turn,
      );
      if (rawMoves.length === 0) {
        this.#cachedStatus = Object.freeze({
          kind: 'win' as const,
          winner: oppositeColor(this.turn),
        });
        return this.#cachedStatus;
      }
      this.#cachedStatus = Object.freeze({
        kind: 'draw' as const,
        reason: drawReason,
      });
      return this.#cachedStatus;
    }

    if (this.legalMoves().length === 0) {
      this.#cachedStatus = Object.freeze({
        kind: 'win' as const,
        winner: oppositeColor(this.turn),
      });
      return this.#cachedStatus;
    }

    this.#cachedStatus = Object.freeze({ kind: 'ongoing' as const });
    return this.#cachedStatus;
  }
}

export function createInitialPosition(rules: Rules): Position {
  const frozenRules = validateAndFreezeRules(rules);
  const geometry = getBoardGeometry(frozenRules.boardSize);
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
    rules: frozenRules,
    pieces,
    turn: frozenRules.firstMover,
    kingMoveHalfMoves: 0,
    endgameHalfMoves: 0,
  });
}

export function createCustomPosition(options: CustomPositionOptions): Position {
  const frozenRules = validateAndFreezeRules(options.rules);
  const geometry = getBoardGeometry(frozenRules.boardSize);
  const turn = options.turn ?? frozenRules.firstMover;
  const kingMoveHalfMoves = options.kingMoveHalfMoves ?? 0;
  const endgameHalfMoves = options.endgameHalfMoves ?? 0;

  if (turn !== 'white' && turn !== 'black') {
    throw new InvalidPositionError(
      `Invalid turn color '${String(turn)}'; expected 'white' or 'black'`,
    );
  }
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
    rules: frozenRules,
    pieces: piecesArr,
    turn,
    kingMoveHalfMoves,
    endgameHalfMoves,
  });
}

function validatePiecePlacement(
  geometry: ReturnType<typeof getBoardGeometry>,
  sq: Square,
  piece: Piece,
): void {
  if (piece.color !== 'white' && piece.color !== 'black') {
    throw new InvalidPositionError(
      `Invalid piece color '${String(piece.color)}' at square ${sq}`,
    );
  }
  if (piece.kind !== 'man' && piece.kind !== 'king') {
    throw new InvalidPositionError(
      `Invalid piece kind '${String(piece.kind)}' at square ${sq}`,
    );
  }
  if (piece.kind === 'man' && geometry.isPromotionSquare(sq, piece.color)) {
    throw new InvalidPositionError(
      `A ${piece.color} man cannot be placed on its promotion square ${sq}`,
    );
  }
}
