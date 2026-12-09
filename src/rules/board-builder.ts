import { getBoardGeometry } from './board.js';
import { InvalidPositionError } from './errors.js';
import {
  createCustomPosition,
  validateAndFreezeRules,
} from './position.js';
import { Color, Piece, Position, Rules, Square } from './types.js';

export class BoardBuilder {
  private readonly rules: Rules;
  private readonly pieces = new Map<Square, Piece>();
  private currentTurn: Color;
  private kingMoveClock: number = 0;
  private endgameClock: number = 0;

  constructor(rules: Rules) {
    this.rules = validateAndFreezeRules(rules);
    this.currentTurn = this.rules.firstMover;
  }

  turn(color: Color): this {
    this.currentTurn = color;
    return this;
  }

  kingMoveHalfMoves(halfMoves: number): this {
    if (!Number.isInteger(halfMoves) || halfMoves < 0) {
      throw new InvalidPositionError(
        `kingMoveHalfMoves must be a non-negative integer, got ${halfMoves}`,
      );
    }
    this.kingMoveClock = halfMoves;
    return this;
  }

  endgameHalfMoves(halfMoves: number): this {
    if (!Number.isInteger(halfMoves) || halfMoves < 0) {
      throw new InvalidPositionError(
        `endgameHalfMoves must be a non-negative integer, got ${halfMoves}`,
      );
    }
    this.endgameClock = halfMoves;
    return this;
  }

  place(sq: Square, color: Color, kind: 'man' | 'king' = 'man'): this {
    const geometry = getBoardGeometry(this.rules.boardSize);
    if (!Number.isInteger(sq) || sq < 0 || sq >= geometry.squareCount) {
      throw new InvalidPositionError(`Square ${sq} is out of bounds`);
    }
    if (kind === 'man' && geometry.isPromotionSquare(sq, color)) {
      throw new InvalidPositionError(
        `A ${color} man cannot be placed on its promotion square ${sq}`,
      );
    }
    this.pieces.set(sq, Object.freeze({ color, kind }));
    return this;
  }

  whiteMan(...squares: Square[]): this {
    for (const sq of squares) {
      this.place(sq, 'white', 'man');
    }
    return this;
  }

  whiteKing(...squares: Square[]): this {
    for (const sq of squares) {
      this.place(sq, 'white', 'king');
    }
    return this;
  }

  blackMan(...squares: Square[]): this {
    for (const sq of squares) {
      this.place(sq, 'black', 'man');
    }
    return this;
  }

  blackKing(...squares: Square[]): this {
    for (const sq of squares) {
      this.place(sq, 'black', 'king');
    }
    return this;
  }

  remove(sq: Square): this {
    this.pieces.delete(sq);
    return this;
  }

  clear(): this {
    this.pieces.clear();
    return this;
  }

  build(): Position {
    return createCustomPosition({
      rules: this.rules,
      pieces: this.pieces,
      turn: this.currentTurn,
      kingMoveHalfMoves: this.kingMoveClock,
      endgameHalfMoves: this.endgameClock,
    });
  }
}
