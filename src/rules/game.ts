import { IllegalMoveError } from './errors.js';
import { createInitialPosition } from './position.js';
import { GameStatus, Move, Position, Rules } from './types.js';

export interface GameHistoryEntry {
  readonly move: Move;
  readonly positionBefore: Position;
  readonly positionAfter: Position;
}

const REPETITION_DRAW: GameStatus = Object.freeze({
  kind: 'draw',
  reason: 'repetition',
});

export class Game {
  private currentPosition: Position;
  private readonly history: GameHistoryEntry[] = [];
  private readonly keyCounts = new Map<bigint, number>();

  constructor(rulesOrPosition: Rules | Position) {
    this.currentPosition =
      'pieceAt' in rulesOrPosition
        ? rulesOrPosition
        : createInitialPosition(rulesOrPosition);
    this.recordPositionKey(this.currentPosition.repetitionKey);
  }

  get position(): Position {
    return this.currentPosition;
  }

  get rules(): Rules {
    return this.currentPosition.rules;
  }

  get moves(): readonly Move[] {
    return Object.freeze(this.history.map((h) => h.move));
  }

  get entries(): readonly GameHistoryEntry[] {
    return Object.freeze([...this.history]);
  }

  play(move: Move): void {
    const currentStatus = this.status();
    if (currentStatus.kind !== 'ongoing') {
      throw new IllegalMoveError(
        `Cannot play move when game status is ${currentStatus.kind}`,
      );
    }

    const nextPosition = this.currentPosition.apply(move);
    const frozenMove: Move = Object.freeze({
      from: move.from,
      path: Object.freeze([...move.path]),
      captured: Object.freeze([...move.captured]),
      promotes: move.promotes,
    });

    this.history.push(
      Object.freeze({
        move: frozenMove,
        positionBefore: this.currentPosition,
        positionAfter: nextPosition,
      }),
    );

    this.currentPosition = nextPosition;
    this.recordPositionKey(nextPosition.repetitionKey);
  }

  status(): GameStatus {
    const drawLimit = this.currentPosition.rules.draw.occurrencesForDraw;
    const occurrences =
      this.keyCounts.get(this.currentPosition.repetitionKey) ?? 0;

    if (occurrences >= drawLimit) {
      return REPETITION_DRAW;
    }

    return this.currentPosition.status();
  }

  occurrenceCount(key: bigint = this.currentPosition.repetitionKey): number {
    return this.keyCounts.get(key) ?? 0;
  }

  private recordPositionKey(key: bigint): void {
    const prev = this.keyCounts.get(key) ?? 0;
    this.keyCounts.set(key, prev + 1);
  }
}
