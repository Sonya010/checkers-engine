import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { getBoardSquares } from '../../src/rules/board.js';
import { movesEqual } from '../../src/rules/move-generator.js';
import { createCustomPosition } from '../../src/rules/position.js';
import { Piece, Square } from '../../src/rules/types.js';
import { computePositionKey } from '../../src/rules/zobrist.js';
import { internationalRules } from '../../src/rules/variants/index.js';
import {
  ALL_VARIANTS,
  arbitraryKingRichPosition,
  arbitraryPlayoutIndices,
  playRandomPlayout,
  playRandomPlayoutFrom,
  rulesArbitrary,
} from '../helpers/generators.js';
import { rotateMove180, rotatePosition180 } from '../helpers/symmetry.js';

describe('Rules property-based invariants (fast-check, fixed seeds)', () => {
  it('never produces duplicate captured squares in any legal move on king-rich positions and long playouts', () => {
    fc.assert(
      fc.property(arbitraryKingRichPosition(rulesArbitrary, 2, 20), (pos) => {
        for (const move of pos.legalMoves()) {
          expect(new Set(move.captured).size).toBe(move.captured.length);
        }
      }),
      { numRuns: 150, seed: 1001 },
    );

    fc.assert(
      fc.property(rulesArbitrary, arbitraryPlayoutIndices(120), (rules, indices) => {
        const positions = playRandomPlayout(rules, indices);
        for (const pos of positions) {
          for (const move of pos.legalMoves()) {
            expect(new Set(move.captured).size).toBe(move.captured.length);
          }
        }
      }),
      { numRuns: 30, seed: 1002 },
    );
  });

  it('never cuts a capture series short when further captures remain available', () => {
    fc.assert(
      fc.property(arbitraryKingRichPosition(rulesArbitrary, 3, 18), (pos) => {
        const moves = pos.legalMoves();
        if (moves.length === 0 || moves[0].captured.length === 0) {
          return;
        }

        const squares = getBoardSquares(pos.rules.boardSize);
        for (const move of moves) {
          if (
            move.promotes &&
            pos.rules.promotionDuringCapture === 'ends-move'
          ) {
            continue;
          }

          const movedPiece = pos.pieceAt(move.from);
          if (movedPiece === null) {
            throw new Error('Expected piece at move origin');
          }

          const endSq = move.path[move.path.length - 1];
          const midCaptureKind =
            movedPiece.kind === 'king' ||
            (move.promotes &&
              pos.rules.promotionDuringCapture === 'continue-as-king')
              ? 'king'
              : 'man';

          const capturedSet = new Set(move.captured);
          const checkPieces = new Map<Square, Piece>();

          for (const sq of squares) {
            if (sq === move.from || sq === endSq) {
              continue;
            }
            if (capturedSet.has(sq)) {
              checkPieces.set(sq, { color: pos.turn, kind: 'king' });
              continue;
            }
            const existing = pos.pieceAt(sq);
            if (existing !== null) {
              checkPieces.set(sq, existing);
            }
          }

          checkPieces.set(endSq, { color: pos.turn, kind: midCaptureKind });

          if (
            midCaptureKind === 'man' &&
            move.promotes &&
            pos.rules.promotionDuringCapture === 'stay-man-if-continues'
          ) {
            continue;
          }

          const probePos = createCustomPosition({
            rules: pos.rules,
            pieces: checkPieces,
            turn: pos.turn,
          });
          const furtherFromEnd = probePos
            .legalMoves()
            .filter((m) => m.from === endSq && m.captured.length > 0);
          expect(furtherFromEnd).toHaveLength(0);
        }
      }),
      { numRuns: 150, seed: 1003 },
    );
  });

  it('maintains exact material, empty captured squares, path length, and crowning after apply', () => {
    for (const rules of ALL_VARIANTS) {
      fc.assert(
        fc.property(arbitraryPlayoutIndices(100), (indices) => {
          const positions = playRandomPlayout(rules, indices);
          const squares = getBoardSquares(rules.boardSize);

          for (let i = 0; i < positions.length - 1; i++) {
            const pos = positions[i];
            const moves = pos.legalMoves();
            const move = moves[indices[i] % moves.length];
            const next = positions[i + 1];

            if (move.captured.length > 0) {
              expect(move.path.length).toBe(move.captured.length);
            } else {
              expect(move.path.length).toBe(1);
            }

            const movedPiece = pos.pieceAt(move.from);
            if (movedPiece === null) {
              throw new Error('Expected piece at move.from');
            }

            let moverBefore = 0;
            let oppBefore = 0;
            let moverAfter = 0;
            let oppAfter = 0;

            for (const sq of squares) {
              const pBefore = pos.pieceAt(sq);
              if (pBefore !== null) {
                if (pBefore.color === pos.turn) moverBefore++;
                else oppBefore++;
              }
              const pAfter = next.pieceAt(sq);
              if (pAfter !== null) {
                if (pAfter.color === pos.turn) moverAfter++;
                else oppAfter++;
              }
            }

            expect(moverAfter).toBe(moverBefore);
            expect(oppAfter).toBe(oppBefore - move.captured.length);

            for (const capSq of move.captured) {
              expect(next.pieceAt(capSq)).toBeNull();
            }

            const endSq = move.path[move.path.length - 1];
            const landed = next.pieceAt(endSq);
            expect(landed).toEqual({
              color: pos.turn,
              kind:
                movedPiece.kind === 'king' || move.promotes ? 'king' : 'man',
            });
          }
        }),
        { numRuns: 20, seed: 1004 },
      );
    }
  });

  it('keeps incremental Zobrist repetitionKey equal to full recomputation across long playouts', () => {
    fc.assert(
      fc.property(rulesArbitrary, arbitraryPlayoutIndices(100), (rules, indices) => {
        const positions = playRandomPlayout(rules, indices);
        const squares = getBoardSquares(rules.boardSize);

        for (const pos of positions) {
          const pieces: (Piece | null)[] = squares.map((sq) => pos.pieceAt(sq));
          expect(pos.repetitionKey).toBe(computePositionKey(pieces, pos.turn));
        }
      }),
      { numRuns: 30, seed: 1005 },
    );
  });

  it('preserves 180-degree board rotation symmetry with colour inversion on king-rich positions', () => {
    fc.assert(
      fc.property(arbitraryKingRichPosition(rulesArbitrary, 2, 18), (pos) => {
        const rotatedPos = rotatePosition180(pos);
        const originalRotated = pos
          .legalMoves()
          .map((m) => rotateMove180(m, pos.rules.boardSize));
        const rotatedLegal = rotatedPos.legalMoves();

        expect(rotatedLegal).toHaveLength(originalRotated.length);
        for (const rm of originalRotated) {
          expect(rotatedLegal.some((m) => movesEqual(m, rm))).toBe(true);
        }
      }),
      { numRuns: 150, seed: 1006 },
    );
  });

  it('maintains incremental key and capture invariants on near-limit clock playouts and crowded 10x10 king endgames', () => {
    fc.assert(
      fc.property(
        arbitraryKingRichPosition(rulesArbitrary, 2, 7, true),
        arbitraryPlayoutIndices(20),
        (startPos, indices) => {
          const positions = playRandomPlayoutFrom(startPos, indices);
          const squares = getBoardSquares(startPos.rules.boardSize);
          for (const pos of positions) {
            const pieces: (Piece | null)[] = squares.map((sq) =>
              pos.pieceAt(sq),
            );
            expect(pos.repetitionKey).toBe(computePositionKey(pieces, pos.turn));
            for (const move of pos.legalMoves()) {
              expect(new Set(move.captured).size).toBe(move.captured.length);
            }
          }
        },
      ),
      { numRuns: 60, seed: 1007 },
    );

    fc.assert(
      fc.property(
        arbitraryKingRichPosition(fc.constant(internationalRules), 14, 24),
        (pos) => {
          const moves = pos.legalMoves();
          if (moves.length > 0 && moves[0].captured.length > 0) {
            const maxCap = Math.max(...moves.map((m) => m.captured.length));
            expect(moves.every((m) => m.captured.length === maxCap)).toBe(true);
          }
        },
      ),
      { numRuns: 80, seed: 1008 },
    );
  });
});
