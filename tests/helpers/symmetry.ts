import { getBoardGeometry } from '../../src/rules/board.js';
import { createCustomPosition, oppositeColor } from '../../src/rules/position.js';
import { BoardSize, Move, Piece, Position, Square } from '../../src/rules/types.js';

export function rotateSquare180(sq: Square, boardSize: BoardSize): Square {
  const geometry = getBoardGeometry(boardSize);
  return geometry.squareCount - 1 - sq;
}

export function rotateMove180(move: Move, boardSize: BoardSize): Move {
  return {
    from: rotateSquare180(move.from, boardSize),
    path: move.path.map((sq) => rotateSquare180(sq, boardSize)),
    captured: move.captured.map((sq) => rotateSquare180(sq, boardSize)),
    promotes: move.promotes,
  };
}

export function rotatePosition180(position: Position): Position {
  const boardSize = position.rules.boardSize;
  const geometry = getBoardGeometry(boardSize);
  const rotatedPieces: (Piece | null)[] = Array.from(
    { length: geometry.squareCount },
    () => null,
  );

  for (let sq = 0; sq < geometry.squareCount; sq++) {
    const piece = position.pieceAt(sq);
    if (piece !== null) {
      const targetSq = rotateSquare180(sq, boardSize);
      rotatedPieces[targetSq] = {
        color: oppositeColor(piece.color),
        kind: piece.kind,
      };
    }
  }

  return createCustomPosition({
    rules: position.rules,
    pieces: rotatedPieces,
    turn: oppositeColor(position.turn),
    kingMoveHalfMoves: position.kingMoveHalfMoves,
    endgameHalfMoves: position.endgameHalfMoves,
  });
}
