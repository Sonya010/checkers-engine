import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { replayFromFile } from '../../src/cli/commands/replay.js';
import { ParseError } from '../../src/notation/errors.js';
import { replayPdn } from '../../src/notation/pdn/parser.js';

const FIXTURES_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../fixtures',
);

describe('E2E PDN file fixtures across all three variants', () => {
  it.each([
    ['ukrainian-win.pdn', 'ukrainian', 39, 'white'],
    ['english-win.pdn', 'english', 50, 'white'],
    ['international-win.pdn', 'international', 69, 'white'],
  ])(
    'replays %s identically via replayPdn and CLI replayFromFile with verified result',
    (filename, expectedVariant, expectedPlies, expectedWinner) => {
      const filePath = path.join(FIXTURES_DIR, filename);
      const text = fs.readFileSync(filePath, 'utf-8');

      const libResult = replayPdn(text);
      const cliResult = replayFromFile(filePath);

      expect(libResult.rules.id).toBe(expectedVariant);
      expect(cliResult.rules.id).toBe(expectedVariant);
      expect(libResult.appliedMoves).toHaveLength(expectedPlies);
      expect(cliResult.steps).toHaveLength(expectedPlies);
      expect(libResult.finalStatus).toEqual({
        kind: 'win',
        winner: expectedWinner,
      });
      expect(cliResult.finalStatus).toEqual(libResult.finalStatus);
    },
  );

  it('rejects invalid-move.pdn with ParseError and exact line and column', () => {
    const invalidPath = path.join(FIXTURES_DIR, 'invalid-move.pdn');
    expect(() => replayFromFile(invalidPath)).toThrow(ParseError);
    expect(() => replayFromFile(invalidPath)).toThrow(
      expect.objectContaining({ line: 5, column: 4 }),
    );
  });
});
