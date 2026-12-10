import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

import { CLI_USAGE_TEXT } from '../../src/cli/index.js';

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const CLI_ENTRY = path.join(ROOT_DIR, 'src/cli/index.ts');
const TSX_LOADER = pathToFileURL(
  createRequire(import.meta.url).resolve('tsx/esm'),
).href;

function runCliProcess(args: readonly string[], stdinText?: string) {
  return spawnSync(process.execPath, ['--import', TSX_LOADER, CLI_ENTRY, ...args], {
    cwd: ROOT_DIR,
    input: stdinText,
    encoding: 'utf8',
    timeout: 15000,
  });
}

describe('E2E CLI invoked as a separate child process', () => {
  it('prints exact usage text and exits 0 on help command', () => {
    const res = runCliProcess(['help']);
    expect(res.status).toBe(0);
    expect(res.stdout).toBe(CLI_USAGE_TEXT);
  });

  it('replays Ukrainian, English, and International fixture PDN files and exits 0', () => {
    const ua = runCliProcess(['replay', 'tests/fixtures/ukrainian-win.pdn']);
    expect(ua.status).toBe(0);
    expect(ua.stdout).toContain('Replaying game (ukrainian): 39 half-moves');
    expect(ua.stdout).toContain('Final status: white wins');

    const en = runCliProcess(['replay', 'tests/fixtures/english-win.pdn']);
    expect(en.status).toBe(0);
    expect(en.stdout).toContain('Replaying game (english): 50 half-moves');
    expect(en.stdout).toContain('Final status: white wins');

    const intl = runCliProcess(['replay', 'tests/fixtures/international-win.pdn']);
    expect(intl.status).toBe(0);
    expect(intl.stdout).toContain('Replaying game (international): 69 half-moves');
    expect(intl.stdout).toContain('Final status: white wins');
  });

  it('exits 1 with error message on invalid PDN file, missing file, unknown command, and unknown variant', () => {
    const invalidMove = runCliProcess(['replay', 'tests/fixtures/invalid-move.pdn']);
    expect(invalidMove.status).toBe(1);
    expect(invalidMove.stderr).toContain('Error:');
    expect(invalidMove.stderr).toContain('at line 5, column 4');

    const missingFile = runCliProcess(['replay', 'tests/fixtures/does-not-exist.pdn']);
    expect(missingFile.status).toBe(1);
    expect(missingFile.stderr).toContain('Error:');

    const unknownCmd = runCliProcess(['nonexistent']);
    expect(unknownCmd.status).toBe(1);
    expect(unknownCmd.stderr).toContain("Unknown command 'nonexistent'");

    const unknownRules = runCliProcess(['botmatch', '--rules', 'mars']);
    expect(unknownRules.status).toBe(1);
    expect(unknownRules.stderr).toContain('Unsupported or unknown rules variant: mars');
  });

  it('runs botmatch for International rules and outputs board and PDN', () => {
    const res = runCliProcess([
      'botmatch',
      '--rules',
      'international',
      '--white',
      'minimax:2',
      '--black',
      'random',
      '--seed',
      '1',
    ]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('Moves played:');
    expect(res.stdout).toContain('[Rules "international"]');
  });

  it('runs interactive play session through piped stdin and handles invalid moves and quit', () => {
    const res = runCliProcess(
      [
        'play',
        '--rules',
        'ukrainian',
        '--white',
        'human',
        '--black',
        'random',
        '--seed',
        '5',
      ],
      'c3-d4\nbad-input\nquit\n',
    );
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('Bot (black) plays:');
    expect(res.stdout).toContain('Invalid move:');
    expect(res.stdout).toContain('Exiting game.');
  });

  it.each<[string, string[], RegExp]>([
    ['botmatch with human player', ['botmatch', '--white', 'human'], /'--white human' is not supported in botmatch/],
    ['botmatch with missing --rules value', ['botmatch', '--rules'], /Missing value for '--rules'/],
    ['botmatch with malformed minimax depth', ['botmatch', '--white', 'minimax:3abc'], /Invalid minimax depth '3abc'/],
    ['botmatch with zero minimax depth', ['botmatch', '--white', 'minimax:0'], /minimax depth must be a positive integer/],
    ['botmatch with malformed --seed', ['botmatch', '--seed', '12abc'], /Invalid value '12abc' for '--seed'/],
    ['replay Ukrainian file with --rules english override', ['replay', 'tests/fixtures/ukrainian-win.pdn', '--rules', 'english'], /\(using --rules english\)/],
  ])('exits 1 with descriptive stderr error on invalid CLI invocation (%s)', (_label, args, pattern) => {
    const res = runCliProcess(args);
    expect(res.status).toBe(1);
    expect(res.stderr).toMatch(pattern);
  });
});
