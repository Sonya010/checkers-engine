import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { parseCliArgs } from '../../src/cli/index.js';
import { ParseError } from '../../src/notation/errors.js';
import { parseMove } from '../../src/notation/move-notation.js';
import { formatPdn } from '../../src/notation/pdn/formatter.js';
import { replayPdn } from '../../src/notation/pdn/parser.js';
import { PdnResult } from '../../src/notation/types.js';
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

describe('Fuzz testing of parsers and CLI argument parsing', () => {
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

  it('parsePdn finishes cleanly with a game or ParseError on random PDN fragment concatenations in a bounded child process', () => {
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

  it('replayPdn and formatPdn return a valid result or ParseError on arbitrary fuzzed inputs', () => {
    fc.assert(
      fc.property(
        fc
          .array(fc.constantFrom(...PDN_FRAGMENTS), {
            minLength: 1,
            maxLength: 18,
          })
          .map((parts) => parts.join('')),
        (text) => {
          try {
            const replayed = replayPdn(text);
            expect(replayed.appliedMoves.length).toBe(replayed.steps.length);
          } catch (err) {
            expect(err).toBeInstanceOf(ParseError);
          }
        },
      ),
      { numRuns: 150, seed: 5004 },
    );

    fc.assert(
      fc.property(
        fc.dictionary(fc.string({ maxLength: 12 }), fc.string({ maxLength: 15 }), {
          maxKeys: 4,
        }),
        fc.array(
          fc.record({
            moveNumber: fc.oneof(
              fc.constant(undefined),
              fc.integer({ min: -5, max: 50 }),
              fc.constant(Number.NaN),
              fc.constant(1.5),
            ),
            text: fc.oneof(
              fc.constantFrom('c3-d4', '11-15', '1-0', '11 -15', ''),
              fc.string({ maxLength: 10 }),
            ),
            comment: fc.oneof(fc.constant(undefined), fc.string({ maxLength: 10 })),
          }),
          { maxLength: 6 },
        ),
        fc.oneof(
          fc.constantFrom<PdnResult>('1-0', '0-1', '1/2-1/2', '*'),
          fc.constant('2-0' as PdnResult),
        ),
        (headers, moves, result) => {
          try {
            const written = formatPdn({ headers, moves, result });
            expect(written.endsWith('\n')).toBe(true);
          } catch (err) {
            expect(err).toBeInstanceOf(ParseError);
          }
        },
      ),
      { numRuns: 150, seed: 5005 },
    );
  });

  it('runCli exits cleanly with code 0 or 1 on fuzzed CLI argument arrays in a bounded child process', () => {
    const argvSamples = fc.sample(
      fc.array(
        fc.oneof(
          fc.constantFrom(
            'help',
            '--help',
            'botmatch',
            'replay',
            'unknown-cmd',
            '--rules',
            '--white',
            '--black',
            '--seed',
            '--unknown',
            'ukrainian',
            'english',
            'mars',
            'human',
            'random',
            'minimax:1',
            'minimax:abc',
            'minimax:0',
            'iterative:abc',
            '12abc',
            '42',
            'tests/fixtures/does-not-exist.pdn',
          ),
          fc.string({ maxLength: 12 }),
        ),
        { maxLength: 8 },
      ),
      { numRuns: 60, seed: 5006 },
    ).filter((argv) => argv[0] !== 'play' && argv[0] !== 'botmatch');

    const safeArgvSamples = [
      ...argvSamples,
      ['botmatch', '--white', 'human'],
      ['botmatch', '--rules'],
      ['botmatch', '--seed', 'abc'],
      ['botmatch', '--white', 'minimax:abc'],
      ['botmatch', '--white', 'minimax:3abc'],
      ['botmatch', '--white', 'minimax:0'],
      ['botmatch', '--white', 'random', '--black', 'random', '--seed', '1'],
      ['replay', '--rules', 'english'],
    ];

    const tsxLoader = pathToFileURL(
      createRequire(import.meta.url).resolve('tsx/esm'),
    ).href;
    const cliUrl = new URL('../../src/cli/index.ts', import.meta.url).href;

    const script = [
      `import { runCli } from ${JSON.stringify(cliUrl)};`,
      `const cases = ${JSON.stringify(safeArgvSamples)};`,
      'const origOut = process.stdout.write.bind(process.stdout);',
      'const origErr = process.stderr.write.bind(process.stderr);',
      'process.stdout.write = () => true;',
      'process.stderr.write = () => true;',
      'let unexpected = [];',
      'for (const argv of cases) {',
      '  try {',
      '    const code = await runCli(argv);',
      '    if (code !== 0 && code !== 1) unexpected.push({ argv, code });',
      '  } catch (e) {',
      '    unexpected.push({ argv, err: String(e) });',
      '  }',
      '}',
      'process.stdout.write = origOut;',
      'process.stderr.write = origErr;',
      'console.log(JSON.stringify({ total: cases.length, unexpected }));',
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
    expect(report.total).toBe(safeArgvSamples.length);
  });
});
