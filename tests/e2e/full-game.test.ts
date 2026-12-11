import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { runBotMatch } from '../../src/cli/commands/botmatch.js';
import { runPlaySession } from '../../src/cli/commands/play.js';
import { replayFromPdnText } from '../../src/cli/commands/replay.js';
import { ParseError } from '../../src/notation/errors.js';
import {
  englishRules,
  internationalRules,
  ukrainianRules,
} from '../../src/rules/variants/index.js';

describe('End-to-End (E2E) bot matches, play session, and PDN replay', () => {
  it('completes a full RandomBot vs RandomBot game and replays its generated PDN', () => {
    const match = runBotMatch({
      rules: ukrainianRules,
      whiteSpec: 'random:7',
      blackSpec: 'random:13',
      seed: 7,
      maxPlies: 250,
    });

    expect(match.moveList.length).toBeGreaterThan(0);
    expect(['win', 'draw']).toContain(match.status.kind);

    const replayed = replayFromPdnText(match.pdn);
    expect(replayed.steps).toHaveLength(match.moveList.length);
  });

  it('replays botmatch games generated for English and International rules', () => {
    const enMatch = runBotMatch({
      rules: englishRules,
      whiteSpec: 'minimax:2',
      blackSpec: 'random:21',
      seed: 21,
      maxPlies: 150,
    });
    expect(replayFromPdnText(enMatch.pdn).steps).toHaveLength(
      enMatch.moveList.length,
    );

    const intMatch = runBotMatch({
      rules: internationalRules,
      whiteSpec: 'minimax:2',
      blackSpec: 'random:1',
      seed: 1,
      maxPlies: 150,
    });
    expect(replayFromPdnText(intMatch.pdn).steps).toHaveLength(
      intMatch.moveList.length,
    );
  });

  it('auto-detects English rules from PDN header and reports exact line and column on illegal move', () => {
    const validEnglishPdn = [
      '[Event "English Check"]',
      '[Rules "english"]',
      '',
      '1. 11-15 23-19 2. 8-11 22-17 *',
    ].join('\n');

    const replayed = replayFromPdnText(validEnglishPdn);
    expect(replayed.rules.id).toBe('english');
    expect(replayed.steps).toHaveLength(4);

    const invalidPdn = [
      '[Event "Invalid Replay"]',
      '[Rules "english"]',
      '',
      '1. 11-15 23-18',
      '2. 15-16 *',
    ].join('\n');

    expect(() => replayFromPdnText(invalidPdn)).toThrow(ParseError);
    expect(() => replayFromPdnText(invalidPdn)).toThrow(
      expect.objectContaining({ line: 5, column: 4 }),
    );
  });

  it('processes piped multi-line stdin in runPlaySession without dropping buffered lines', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let capturedOutput = '';
    output.on('data', (chunk) => {
      capturedOutput += chunk.toString();
    });

    input.end('c3-d4\ninvalid-move\nb6-a5\nd4-c5\nquit\n');

    const game = await runPlaySession({
      rules: ukrainianRules,
      whiteSpec: 'human',
      blackSpec: 'human',
      input,
      output,
    });

    expect(game.moves.length).toBe(3);
    expect(capturedOutput).toContain('Invalid move:');
    expect(capturedOutput).toContain('Exiting game.');
  });

  it('assigns the black bot a distinct default seed offset from the white bot in runBotMatch', () => {
    const base = {
      rules: englishRules,
      whiteSpec: 'random',
      seed: 3,
      maxPlies: 8,
    };

    const defaultBlack = runBotMatch({ ...base, blackSpec: 'random' });
    const sameSeedBlack = runBotMatch({ ...base, blackSpec: 'random:3' });

    expect(defaultBlack.moveList).not.toEqual(sameSeedBlack.moveList);
  });
});
