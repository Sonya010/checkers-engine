import { FILE_LETTERS } from '../notation/coordinates.js';
import { formatMove } from '../notation/move-notation.js';
import { squareFromCoords } from '../rules/board.js';
import { GameStatus, Piece, Position } from '../rules/types.js';

export function formatStatusText(status: GameStatus): string {
  if (status.kind === 'win') {
    return `${status.winner} wins`;
  }
  if (status.kind === 'draw') {
    return `draw (${status.reason})`;
  }
  return 'ongoing';
}

export function formatPieceSymbol(piece: Piece | null): string {
  if (piece === null) {
    return '.';
  }
  if (piece.color === 'white') {
    return piece.kind === 'king' ? 'W' : 'w';
  }
  return piece.kind === 'king' ? 'B' : 'b';
}

export function renderBoard(position: Position): string {
  const size = position.rules.boardSize;
  const showNumbers = position.rules.coordinateFormat === 'numeric';
  const squaresPerRow = size / 2;
  const lines: string[] = [];

  const fileRow = '    ' + FILE_LETTERS.slice(0, size).split('').join(' ');
  lines.push(fileRow);
  lines.push('  +' + '-'.repeat(size * 2 + 1) + '+');

  for (let r = 0; r < size; r++) {
    const rankLabel = String(size - r).padStart(2, ' ');
    const cells: string[] = [];

    for (let c = 0; c < size; c++) {
      const sq = squareFromCoords(r, c, size);
      if (sq === null) {
        cells.push(' ');
      } else {
        cells.push(formatPieceSymbol(position.pieceAt(sq)));
      }
    }

    const firstNum = r * squaresPerRow + 1;
    const lastNum = (r + 1) * squaresPerRow;
    const numSuffix = showNumbers
      ? `   (${String(firstNum).padStart(2, ' ')}-${String(lastNum).padStart(2, ' ')})`
      : '';

    lines.push(`${rankLabel}| ${cells.join(' ')} |${rankLabel}${numSuffix}`);
  }

  lines.push('  +' + '-'.repeat(size * 2 + 1) + '+');
  lines.push(fileRow);

  return lines.join('\n');
}

export function renderPositionSummary(position: Position): string {
  const boardText = renderBoard(position);
  const status = position.status();
  const legal = position.legalMoves();
  const formattedMoves = legal.map((m) => formatMove(m, position.rules));

  const infoLines: string[] = [
    boardText,
    `Rules: ${position.rules.id} | Turn: ${position.turn}`,
  ];

  if (status.kind === 'ongoing') {
    infoLines.push(
      `Legal moves (${formattedMoves.length}): ${formattedMoves.join(', ')}`,
    );
  } else {
    infoLines.push(`Game Over: ${formatStatusText(status)}`);
  }

  return infoLines.join('\n');
}
