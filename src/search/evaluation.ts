import {
  getBoardSquares,
  getSquareCoords,
  squareFromCoords,
} from '../rules/board.js';
import { BoardSize, Color, Piece, Position } from '../rules/types.js';
import { EvaluationWeights } from './types.js';

export const WIN_SCORE = 100000;
export const DRAW_SCORE = 0;

export const DEFAULT_EVALUATION_WEIGHTS: EvaluationWeights = Object.freeze({
  manValue: 100,
  kingValue: 300,
  advancementWeight: 4,
  centerWeight: 8,
  backRankWeight: 10,
  edgePenalty: 4,
  mainDiagonalKingBonus: 12,
  mobilityWeight: 2,
  supportWeight: 5,
  tempoBonus: 3,
});

function validateWeight(value: number | undefined, fallback: number, name: string): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isFinite(value)) {
    throw new RangeError(`weights.${name} must be a finite number, got ${value}`);
  }
  return value;
}

export function createEvaluationWeights(
  overrides?: Partial<EvaluationWeights>,
): EvaluationWeights {
  if (!overrides) {
    return DEFAULT_EVALUATION_WEIGHTS;
  }
  return Object.freeze({
    manValue: validateWeight(
      overrides.manValue,
      DEFAULT_EVALUATION_WEIGHTS.manValue,
      'manValue',
    ),
    kingValue: validateWeight(
      overrides.kingValue,
      DEFAULT_EVALUATION_WEIGHTS.kingValue,
      'kingValue',
    ),
    advancementWeight: validateWeight(
      overrides.advancementWeight,
      DEFAULT_EVALUATION_WEIGHTS.advancementWeight,
      'advancementWeight',
    ),
    centerWeight: validateWeight(
      overrides.centerWeight,
      DEFAULT_EVALUATION_WEIGHTS.centerWeight,
      'centerWeight',
    ),
    backRankWeight: validateWeight(
      overrides.backRankWeight,
      DEFAULT_EVALUATION_WEIGHTS.backRankWeight,
      'backRankWeight',
    ),
    edgePenalty: validateWeight(
      overrides.edgePenalty,
      DEFAULT_EVALUATION_WEIGHTS.edgePenalty,
      'edgePenalty',
    ),
    mainDiagonalKingBonus: validateWeight(
      overrides.mainDiagonalKingBonus,
      DEFAULT_EVALUATION_WEIGHTS.mainDiagonalKingBonus,
      'mainDiagonalKingBonus',
    ),
    mobilityWeight: validateWeight(
      overrides.mobilityWeight,
      DEFAULT_EVALUATION_WEIGHTS.mobilityWeight,
      'mobilityWeight',
    ),
    supportWeight: validateWeight(
      overrides.supportWeight,
      DEFAULT_EVALUATION_WEIGHTS.supportWeight,
      'supportWeight',
    ),
    tempoBonus: validateWeight(
      overrides.tempoBonus,
      DEFAULT_EVALUATION_WEIGHTS.tempoBonus,
      'tempoBonus',
    ),
  });
}

export function evaluatePosition(
  position: Position,
  perspective: Color = position.turn,
  weights: EvaluationWeights = DEFAULT_EVALUATION_WEIGHTS,
): number {
  const status = position.status();
  if (status.kind === 'win') {
    return status.winner === perspective ? WIN_SCORE : -WIN_SCORE;
  }
  if (status.kind === 'draw') {
    return DRAW_SCORE;
  }

  const boardSize = position.rules.boardSize;
  const squares = getBoardSquares(boardSize);

  let whiteScore = 0;
  let blackScore = 0;

  for (let i = 0; i < squares.length; i++) {
    const sq = squares[i];
    const piece = position.pieceAt(sq);
    if (piece === null) {
      continue;
    }

    const { row, col } = getSquareCoords(sq, boardSize);
    const pieceScore = evaluateSinglePiece(
      position,
      piece,
      row,
      col,
      boardSize,
      weights,
    );

    if (piece.color === 'white') {
      whiteScore += pieceScore;
    } else {
      blackScore += pieceScore;
    }
  }

  if (position.turn === 'white') {
    whiteScore += weights.tempoBonus;
  } else {
    blackScore += weights.tempoBonus;
  }

  const netWhite = whiteScore - blackScore;
  return perspective === 'white' ? netWhite : -netWhite;
}

function evaluateSinglePiece(
  position: Position,
  piece: Piece,
  row: number,
  col: number,
  boardSize: BoardSize,
  weights: EvaluationWeights,
): number {
  let score = piece.kind === 'king' ? weights.kingValue : weights.manValue;

  const isCenterRow = row >= 2 && row < boardSize - 2;
  const isCenterCol = col >= 2 && col < boardSize - 2;
  if (isCenterRow && isCenterCol) {
    score += weights.centerWeight;
  } else if (isCenterRow || isCenterCol) {
    score += Math.floor(weights.centerWeight / 2);
  }

  if (piece.kind === 'man') {
    if (piece.color === 'white') {
      const advancement = boardSize - 1 - row;
      score += advancement * weights.advancementWeight;
      if (row === boardSize - 1) {
        score += weights.backRankWeight;
      }
    } else {
      const advancement = row;
      score += advancement * weights.advancementWeight;
      if (row === 0) {
        score += weights.backRankWeight;
      }
    }

    if (col === 0 || col === boardSize - 1) {
      score -= weights.edgePenalty;
    }

    score += evaluateManSupport(position, piece.color, row, col, boardSize) *
      weights.supportWeight;
    score += evaluateManMobility(position, piece.color, row, col, boardSize) *
      weights.mobilityWeight;
  } else {
    if (row + col === boardSize - 1) {
      score += weights.mainDiagonalKingBonus;
    }
    score += evaluateKingMobility(position, row, col, boardSize) *
      weights.mobilityWeight;
  }

  return score;
}

function evaluateManSupport(
  position: Position,
  color: Color,
  row: number,
  col: number,
  boardSize: BoardSize,
): number {
  const behindRow = color === 'white' ? row + 1 : row - 1;
  let supporters = 0;

  for (const dc of [-1, 1]) {
    const neighborSq = squareFromCoords(behindRow, col + dc, boardSize);
    if (neighborSq !== null) {
      const neighbor = position.pieceAt(neighborSq);
      if (neighbor !== null && neighbor.color === color) {
        supporters++;
      }
    }
  }

  return supporters;
}

function evaluateManMobility(
  position: Position,
  color: Color,
  row: number,
  col: number,
  boardSize: BoardSize,
): number {
  const forwardRow = color === 'white' ? row - 1 : row + 1;
  let openSquares = 0;

  for (const dc of [-1, 1]) {
    const targetSq = squareFromCoords(forwardRow, col + dc, boardSize);
    if (targetSq !== null && position.pieceAt(targetSq) === null) {
      openSquares++;
    }
  }

  return openSquares;
}

function evaluateKingMobility(
  position: Position,
  row: number,
  col: number,
  boardSize: BoardSize,
): number {
  let openSquares = 0;

  for (const dr of [-1, 1]) {
    for (const dc of [-1, 1]) {
      const targetSq = squareFromCoords(row + dr, col + dc, boardSize);
      if (targetSq !== null && position.pieceAt(targetSq) === null) {
        openSquares++;
      }
    }
  }

  return openSquares;
}
