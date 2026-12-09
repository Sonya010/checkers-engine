import { BoardSize, Color, Direction, Square, SquareCoords } from './types.js';

export const DIR_NW: Direction = 0;
export const DIR_NE: Direction = 1;
export const DIR_SW: Direction = 2;
export const DIR_SE: Direction = 3;

export const ALL_DIRECTIONS: readonly Direction[] = Object.freeze([
  DIR_NW,
  DIR_NE,
  DIR_SW,
  DIR_SE,
]);

export const WHITE_FORWARD_DIRS: readonly Direction[] = Object.freeze([
  DIR_NW,
  DIR_NE,
]);

export const BLACK_FORWARD_DIRS: readonly Direction[] = Object.freeze([
  DIR_SW,
  DIR_SE,
]);

export const MAX_BOARD_SIZE: BoardSize = 10;
export const MAX_SQUARE_COUNT = (MAX_BOARD_SIZE * MAX_BOARD_SIZE) / 2;

const DELTAS: Readonly<Record<Direction, readonly [number, number]>> =
  Object.freeze({
    [DIR_NW]: Object.freeze([-1, -1] as const),
    [DIR_NE]: Object.freeze([-1, 1] as const),
    [DIR_SW]: Object.freeze([1, -1] as const),
    [DIR_SE]: Object.freeze([1, 1] as const),
  });

export interface BoardGeometry {
  readonly size: BoardSize;
  readonly squareCount: number;
  readonly piecesPerPlayer: number;
  readonly squares: readonly Square[];
  readonly coords: readonly SquareCoords[];
  readonly neighbors: readonly (readonly (Square | null)[])[];
  readonly rays: readonly (readonly (readonly Square[])[])[];
  readonly whitePromotionSquares: ReadonlySet<Square>;
  readonly blackPromotionSquares: ReadonlySet<Square>;
  squareFromCoords(row: number, col: number): Square | null;
  isPromotionSquare(sq: Square, color: Color): boolean;
  forwardDirections(color: Color): readonly Direction[];
}

class BoardGeometryImpl implements BoardGeometry {
  readonly size: BoardSize;
  readonly squareCount: number;
  readonly piecesPerPlayer: number;
  readonly squares: readonly Square[];
  readonly coords: readonly SquareCoords[];
  readonly neighbors: readonly (readonly (Square | null)[])[];
  readonly rays: readonly (readonly (readonly Square[])[])[];
  readonly whitePromotionSquares: ReadonlySet<Square>;
  readonly blackPromotionSquares: ReadonlySet<Square>;

  private readonly gridToSquare: readonly (readonly (Square | null)[])[];

  constructor(size: BoardSize) {
    this.size = size;
    this.squareCount = (size * size) / 2;
    this.piecesPerPlayer = size === 8 ? 12 : 20;

    const squaresArr: Square[] = [];
    const coordsArr: SquareCoords[] = [];
    const mutableGrid: (Square | null)[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => null),
    );

    let index = 0;
    const squaresPerRow = size / 2;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if ((r + c) % 2 === 1) {
          squaresArr.push(index);
          coordsArr.push(Object.freeze({ row: r, col: c }));
          mutableGrid[r][c] = index;
          index++;
        }
      }
    }

    this.gridToSquare = Object.freeze(
      mutableGrid.map((row) => Object.freeze(row)),
    );
    this.squares = Object.freeze(squaresArr);
    this.coords = Object.freeze(coordsArr);

    const whitePromo = new Set<Square>();
    for (let i = 0; i < squaresPerRow; i++) {
      whitePromo.add(i);
    }
    this.whitePromotionSquares = whitePromo;

    const blackPromo = new Set<Square>();
    for (let i = this.squareCount - squaresPerRow; i < this.squareCount; i++) {
      blackPromo.add(i);
    }
    this.blackPromotionSquares = blackPromo;

    const neighborsArr: (readonly (Square | null)[])[] = [];
    const raysArr: (readonly (readonly Square[])[])[] = [];

    for (let sq = 0; sq < this.squareCount; sq++) {
      const { row, col } = coordsArr[sq];
      const sqNeighbors: (Square | null)[] = [];
      const sqRays: (readonly Square[])[] = [];

      for (const dir of ALL_DIRECTIONS) {
        const [dr, dc] = DELTAS[dir];
        const nr = row + dr;
        const nc = col + dc;

        if (this.inBounds(nr, nc)) {
          sqNeighbors.push(this.gridToSquare[nr][nc]);
        } else {
          sqNeighbors.push(null);
        }

        const ray: Square[] = [];
        let currR = row + dr;
        let currC = col + dc;
        while (this.inBounds(currR, currC)) {
          const raySq = this.gridToSquare[currR][currC];
          if (raySq !== null) {
            ray.push(raySq);
          }
          currR += dr;
          currC += dc;
        }
        sqRays.push(Object.freeze(ray));
      }

      neighborsArr.push(Object.freeze(sqNeighbors));
      raysArr.push(Object.freeze(sqRays));
    }

    this.neighbors = Object.freeze(neighborsArr);
    this.rays = Object.freeze(raysArr);
  }

  private inBounds(row: number, col: number): boolean {
    return (
      Number.isInteger(row) &&
      Number.isInteger(col) &&
      row >= 0 &&
      row < this.size &&
      col >= 0 &&
      col < this.size
    );
  }

  squareFromCoords(row: number, col: number): Square | null {
    if (!this.inBounds(row, col)) {
      return null;
    }
    return this.gridToSquare[row][col];
  }

  isPromotionSquare(sq: Square, color: Color): boolean {
    return color === 'white'
      ? this.whitePromotionSquares.has(sq)
      : this.blackPromotionSquares.has(sq);
  }

  forwardDirections(color: Color): readonly Direction[] {
    return color === 'white' ? WHITE_FORWARD_DIRS : BLACK_FORWARD_DIRS;
  }
}

const geometryCache = new Map<BoardSize, BoardGeometry>();

export function getBoardGeometry(size: BoardSize): BoardGeometry {
  if (size !== 8 && size !== 10) {
    throw new RangeError(
      `Unsupported board size ${String(size)}; expected 8 or 10`,
    );
  }
  let geo = geometryCache.get(size);
  if (!geo) {
    geo = new BoardGeometryImpl(size);
    geometryCache.set(size, geo);
  }
  return geo;
}

export function resetBoardGeometryCache(): void {
  geometryCache.clear();
}

export function getBoardSquares(boardSize: BoardSize): readonly Square[] {
  return getBoardGeometry(boardSize).squares;
}

export function getSquareCoords(
  sq: Square,
  boardSize: BoardSize,
): SquareCoords {
  const geometry = getBoardGeometry(boardSize);
  if (!Number.isInteger(sq) || sq < 0 || sq >= geometry.squareCount) {
    throw new RangeError(
      `Square index ${sq} is out of range for ${boardSize}x${boardSize} board`,
    );
  }
  return geometry.coords[sq];
}

export function squareFromCoords(
  row: number,
  col: number,
  boardSize: BoardSize,
): Square | null {
  return getBoardGeometry(boardSize).squareFromCoords(row, col);
}
