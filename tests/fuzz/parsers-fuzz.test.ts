import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseCliArgs } from '../../src/cli/index.js';
import { ParseError } from '../../src/notation/errors.js';
import { parseMove } from '../../src/notation/move-notation.js';
import { createInitialPosition } from '../../src/rules/position.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../src/rules/variants/index.js';

const PDN_FRAGMENTS = [
  '[',
  ']',
  '{',
  '}',
  '"',
  '\\',
  '(',
  ')',
  ';',
  '%',
  '\n',
  '\r',
  ' ',
  '\t',
  '1.',
  '2...',
  'Event',
  'Rules',
  'ukrainian',
  'c3-d4',
  'a3:c5:e7',
  '11-15',
  '22x15',
  '1-0',
  '0-1',
  '1/2-1/2',
  '*',
  'zz',
];

describe('Fuzz testing of parsers and CLI argument parsing (PP5)', () => {
  it('parseMove returns a legal move or throws ParseError on arbitrary strings across all variants', () => {
    const positions = [
      createInitialPosition(ukrainianRules),
      createInitialPosition(englishRules),
      createInitialPosition(internationalRules),
    ];

    fc.assert(
      fc.property(
        fc.constantFrom(...positions),
        fc.oneof(
          fc.string({ maxLength: 30 }),
          fc
            .array(fc.constantFrom('a', 'c', '3', '4', '-', ':', 'x', ' ', '0', '9', '}', '['), {
              maxLength: 16,
            })
            .map((chars) => chars.join('')),
        ),
        (pos, input) => {
          try {
            const move = parseMove(input, pos);
            expect(move.path.length).toBeGreaterThanOrEqual(1);
          } catch (err) {
            expect(err).toBeInstanceOf(ParseError);
          }
        },
      ),
      { numRuns: 300, seed: 5001 },
    );
  });

  it('parsePdn finishes cleanly with a game or ParseError on random PDN fragment concatenations in a bounded child process (PP5)', () => {
    const samples = fc.sample(
      fc
        .array(fc.constantFrom(...PDN_FRAGMENTS), {
          minLength: 1,
          maxLength: 25,
        })
        .map((parts) => parts.join('')),
      { numRuns: 200, seed: 5002 },
    );

    const tsxLoader = pathToFileURL(
      createRequire(import.meta.url).resolve('tsx/esm'),
    ).href;
    const parserUrl = new URL(
      '../../src/notation/pdn/parser.ts',
      import.meta.url,
    ).href;

    const script = [
      `import { parsePdn } from ${JSON.stringify(parserUrl)};`,
      `const inputs = ${JSON.stringify(samples)};`,
      'let ok = 0; let parseErrors = 0; let unexpected = [];',
      'for (const text of inputs) {',
      '  try { parsePdn(text); ok++; }',
      '  catch (e) {',
      "    if (e && e.name === 'ParseError') parseErrors++;",
      '    else unexpected.push(String(e));',
      '  }',
      '}',
      'console.log(JSON.stringify({ ok, parseErrors, unexpected }));',
    ].join('\n');

    const child = spawnSync(
      process.execPath,
      ['--import', tsxLoader, '--input-type=module', '-e', script],
      {
        encoding: 'utf8',
        timeout: 15000,
        env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=256' },
      },
    );

    expect(child.status).toBe(0);
    const report = JSON.parse(child.stdout.trim());
    expect(report.unexpected).toEqual([]);
    expect(report.ok + report.parseErrors).toBe(200);
  });

  it('parseCliArgs handles arbitrary CLI argument arrays without throwing', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.oneof(
            fc.constantFrom(
              'play',
              'botmatch',
              'replay',
              'help',
              '--rules',
              '--white',
              '--black',
              '--seed',
              'ukrainian',
              'english',
              'international',
              'NaN',
              '42',
            ),
            fc.string({ maxLength: 20 }),
          ),
          { maxLength: 15 },
        ),
        (argv) => {
          const parsed = parseCliArgs(argv);
          expect(typeof parsed.command).toBe('string');
          expect(typeof parsed.seed).toBe('number');
        },
      ),
      { numRuns: 200, seed: 5003 },
    );
  });
});
