import {
  Color,
  Move,
  Piece,
  PieceKind,
  Position,
  Rules,
  Square,
} from '../../src/rules/types.js';

const DIAGS: readonly [number, number][] = [
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

function coordKey(r: number, c: number): string {
  return `${r},${c}`;
}

function inBounds(r: number, c: number, size: number): boolean {
  return r >= 0 && r < size && c >= 0 && c < size;
}

function isPromotionRow(r: number, color: Color, size: number): boolean {
  return color === 'white' ? r === 0 : r === size - 1;
}

function forwardDiags(color: Color): readonly [number, number][] {
  return color === 'white'
    ? [
        [-1, -1],
        [-1, 1],
      ]
    : [
        [1, -1],
        [1, 1],
      ];
}

export function moveSignature(move: Move): string {
  return `${move.from}|${move.path.join(',')}|${move.captured.join(',')}|${move.promotes ? '1' : '0'}`;
}

export function naiveGenerateLegalMoves(position: Position): Move[] {
  const rules: Rules = position.rules;
  const size = rules.boardSize;
  const grid: (Piece | null)[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => null),
  );
  const gridToSq: number[][] = Array.from({ length: size }, () =>
    Array.from({ length: size }, () => -1),
  );

  let idx = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if ((r + c) % 2 === 1) {
        gridToSq[r][c] = idx;
        grid[r][c] = position.pieceAt(idx);
        idx++;
      }
    }
  }

  const turn = position.turn;
  const allCaptures: Move[] = [];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const piece = grid[r][c];
      if (piece !== null && piece.color === turn) {
        const pieceCaptures = findCapturesFrom(
          grid,
          gridToSq,
          size,
          rules,
          r,
          c,
          r,
          c,
          piece.color,
          piece.kind,
          false,
          [],
          [],
          new Set<string>(),
        );
        for (const m of pieceCaptures) {
          allCaptures.push(m);
        }
      }
    }
  }

  if (allCaptures.length > 0) {
    if (rules.captureChoice === 'maximum') {
      let maxCap = 0;
      for (const m of allCaptures) {
        if (m.captured.length > maxCap) {
          maxCap = m.captured.length;
        }
      }
      return allCaptures.filter((m) => m.captured.length === maxCap);
    }
    return allCaptures;
  }

  const quietMoves: Move[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const piece = grid[r][c];
      if (piece === null || piece.color !== turn) {
        continue;
      }
      const fromSq = gridToSq[r][c];

      if (piece.kind === 'man') {
        for (const [dr, dc] of forwardDiags(turn)) {
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc, size) && grid[nr][nc] === null) {
            quietMoves.push({
              from: fromSq,
              path: [gridToSq[nr][nc]],
              captured: [],
              promotes: isPromotionRow(nr, turn, size),
            });
          }
        }
      } else if (rules.kingsFly) {
        for (const [dr, dc] of DIAGS) {
          let nr = r + dr;
          let nc = c + dc;
          while (inBounds(nr, nc, size) && grid[nr][nc] === null) {
            quietMoves.push({
              from: fromSq,
              path: [gridToSq[nr][nc]],
              captured: [],
              promotes: false,
            });
            nr += dr;
            nc += dc;
          }
        }
      } else {
        for (const [dr, dc] of DIAGS) {
          const nr = r + dr;
          const nc = c + dc;
          if (inBounds(nr, nc, size) && grid[nr][nc] === null) {
            quietMoves.push({
              from: fromSq,
              path: [gridToSq[nr][nc]],
              captured: [],
              promotes: false,
            });
          }
        }
      }
    }
  }

  return quietMoves;
}

function isEmptyCell(
  grid: (Piece | null)[][],
  origR: number,
  origC: number,
  r: number,
  c: number,
): boolean {
  return (r === origR && c === origC) || grid[r][c] === null;
}

function findCapturesFrom(
  grid: (Piece | null)[][],
  gridToSq: number[][],
  size: number,
  rules: Rules,
  origR: number,
  origC: number,
  currR: number,
  currC: number,
  color: Color,
  kind: PieceKind,
  promoted: boolean,
  path: Square[],
  captured: Square[],
  jumped: Set<string>,
): Move[] {
  const results: Move[] = [];
  const origSq = gridToSq[origR][origC];

  if (kind === 'king' && rules.kingsFly) {
    let foundJump = false;

    for (const [dr, dc] of DIAGS) {
      let r = currR + dr;
      let c = currC + dc;
      let victimR = -1;
      let victimC = -1;
      const landings: [number, number][] = [];

      while (inBounds(r, c, size)) {
        const empty = isEmptyCell(grid, origR, origC, r, c);
        if (victimR === -1) {
          if (empty) {
            r += dr;
            c += dc;
            continue;
          }
          if (jumped.has(coordKey(r, c))) {
            break;
          }
          const occ = grid[r][c];
          if (occ !== null && occ.color !== color) {
            victimR = r;
            victimC = c;
          } else {
            break;
          }
        } else {
          if (empty) {
            landings.push([r, c]);
          } else {
            break;
          }
        }
        r += dr;
        c += dc;
      }

      if (victimR === -1 || landings.length === 0) {
        continue;
      }

      foundJump = true;
      const vKey = coordKey(victimR, victimC);
      const vSq = gridToSq[victimR][victimC];
      const nextJumped = new Set(jumped);
      nextJumped.add(vKey);
      const nextCaptured = [...captured, vSq];

      const continuations: Move[] = [];
      const terminalLandings: [number, number][] = [];

      for (const [lr, lc] of landings) {
        const nextPath = [...path, gridToSq[lr][lc]];
        const sub = findCapturesFrom(
          grid,
          gridToSq,
          size,
          rules,
          origR,
          origC,
          lr,
          lc,
          color,
          'king',
          promoted,
          nextPath,
          nextCaptured,
          nextJumped,
        );
        const deeper = sub.filter((m) => m.captured.length > nextCaptured.length);
        if (deeper.length > 0) {
          for (const d of deeper) {
            continuations.push(d);
          }
        } else {
          terminalLandings.push([lr, lc]);
        }
      }

      if (continuations.length > 0) {
        for (const m of continuations) {
          results.push(m);
        }
      } else {
        for (const [lr, lc] of terminalLandings) {
          results.push({
            from: origSq,
            path: [...path, gridToSq[lr][lc]],
            captured: nextCaptured,
            promotes: promoted,
          });
        }
      }
    }

    if (!foundJump && captured.length > 0) {
      results.push({
        from: origSq,
        path: [...path],
        captured: [...captured],
        promotes: promoted,
      });
    }
    return results;
  }

  const dirs =
    kind === 'king' || rules.menCaptureBackward ? DIAGS : forwardDiags(color);
  let foundJump = false;

  for (const [dr, dc] of dirs) {
    const midR = currR + dr;
    const midC = currC + dc;
    const landR = currR + dr * 2;
    const landC = currC + dc * 2;

    if (!inBounds(landR, landC, size)) {
      continue;
    }
    const midKey = coordKey(midR, midC);
    if (jumped.has(midKey)) {
      continue;
    }
    const midPiece = grid[midR][midC];
    if (midPiece === null || midPiece.color === color) {
      continue;
    }
    if (!isEmptyCell(grid, origR, origC, landR, landC)) {
      continue;
    }

    foundJump = true;
    const nextJumped = new Set(jumped);
    nextJumped.add(midKey);
    const nextPath = [...path, gridToSq[landR][landC]];
    const nextCaptured = [...captured, gridToSq[midR][midC]];

    const reachesPromo = kind === 'man' && isPromotionRow(landR, color, size);
    if (reachesPromo && rules.promotionDuringCapture === 'ends-move') {
      results.push({
        from: origSq,
        path: nextPath,
        captured: nextCaptured,
        promotes: true,
      });
    } else if (
      reachesPromo &&
      rules.promotionDuringCapture === 'continue-as-king'
    ) {
      const sub = findCapturesFrom(
        grid,
        gridToSq,
        size,
        rules,
        origR,
        origC,
        landR,
        landC,
        color,
        'king',
        true,
        nextPath,
        nextCaptured,
        nextJumped,
      );
      for (const m of sub) {
        results.push(m);
      }
    } else {
      const sub = findCapturesFrom(
        grid,
        gridToSq,
        size,
        rules,
        origR,
        origC,
        landR,
        landC,
        color,
        kind,
        promoted,
        nextPath,
        nextCaptured,
        nextJumped,
      );
      for (const m of sub) {
        results.push(m);
      }
    }
  }

  if (!foundJump && captured.length > 0) {
    const finalPromotes =
      promoted || (kind === 'man' && isPromotionRow(currR, color, size));
    results.push({
      from: origSq,
      path: [...path],
      captured: [...captured],
      promotes: finalPromotes,
    });
  }

  return results;
}
