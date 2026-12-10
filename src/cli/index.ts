import { getRulesById } from '../rules/variants/index.js';
import { DEFAULT_SEARCH_DEPTH } from '../search/types.js';
import { runBotMatch } from './commands/botmatch.js';
import { runPlaySession } from './commands/play.js';
import { replayFromFile } from './commands/replay.js';
import { formatStatusText, renderBoard } from './renderer.js';

const DEFAULT_BOT_SPEC = `minimax:${DEFAULT_SEARCH_DEPTH}`;

export const CLI_USAGE_TEXT =
  [
    'Usage:',
    '  play --rules <ukrainian|english|international> --white <human|random|minimax:N|iterative:MS> --black <human|random|minimax:N|iterative:MS>',
    '  botmatch --rules <ukrainian|english|international> --white <bot> --black <bot> --seed <N>',
    '  replay <pdn-file> [--rules <ukrainian|english|international>]',
  ].join('\n') + '\n';

export interface ParsedCliArgs {
  readonly command: string;
  readonly rulesId: string;
  readonly explicitRulesId?: string;
  readonly white: string;
  readonly black: string;
  readonly seed: number;
  readonly filePath?: string;
  readonly error?: string;
}

export function parseCliArgs(argv: readonly string[]): ParsedCliArgs {
  const command = argv[0] ?? 'help';
  let rulesId = 'ukrainian';
  let explicitRulesId: string | undefined;
  let white = command === 'botmatch' ? DEFAULT_BOT_SPEC : 'human';
  let black = DEFAULT_BOT_SPEC;
  let explicitWhite = false;
  let explicitBlack = false;
  let seed = 1;
  let filePath: string | undefined;
  let error: string | undefined;

  const setError = (message: string): void => {
    if (error === undefined) {
      error = message;
    }
  };

  let i = 1;
  while (i < argv.length) {
    const arg = argv[i];
    if (arg === '--rules') {
      if (i + 1 >= argv.length) {
        setError("Missing value for '--rules'");
        i++;
        continue;
      }
      rulesId = argv[i + 1];
      explicitRulesId = argv[i + 1];
      i += 2;
      continue;
    }
    if (arg === '--white') {
      if (i + 1 >= argv.length) {
        setError("Missing value for '--white'");
        i++;
        continue;
      }
      white = argv[i + 1];
      explicitWhite = true;
      i += 2;
      continue;
    }
    if (arg === '--black') {
      if (i + 1 >= argv.length) {
        setError("Missing value for '--black'");
        i++;
        continue;
      }
      black = argv[i + 1];
      explicitBlack = true;
      i += 2;
      continue;
    }
    if (arg === '--seed') {
      if (i + 1 >= argv.length) {
        setError("Missing value for '--seed'");
        i++;
        continue;
      }
      const rawSeed = argv[i + 1];
      if (!/^-?\d+$/.test(rawSeed)) {
        setError(`Invalid value '${rawSeed}' for '--seed': expected an integer`);
      } else {
        const parsedSeed = Number.parseInt(rawSeed, 10);
        if (!Number.isSafeInteger(parsedSeed)) {
          setError(
            `Invalid value '${rawSeed}' for '--seed': expected a safe integer`,
          );
        } else {
          seed = parsedSeed;
        }
      }
      i += 2;
      continue;
    }
    if (arg.startsWith('--')) {
      setError(`Unknown option '${arg}'`);
      i++;
      continue;
    }
    if (filePath === undefined) {
      filePath = arg;
    } else {
      setError(`Unexpected argument '${arg}'`);
    }
    i++;
  }

  if (command === 'botmatch') {
    if (explicitWhite && white.trim().toLowerCase() === 'human') {
      setError(
        "Option '--white human' is not supported in botmatch; specify a bot",
      );
    }
    if (explicitBlack && black.trim().toLowerCase() === 'human') {
      setError(
        "Option '--black human' is not supported in botmatch; specify a bot",
      );
    }
  }

  return Object.freeze({
    command,
    rulesId,
    explicitRulesId,
    white,
    black,
    seed,
    filePath,
    error,
  });
}

export async function runCli(argv: readonly string[]): Promise<number> {
  try {
    const parsed = parseCliArgs(argv);

    if (parsed.command === 'help' || parsed.command === '--help') {
      if (parsed.error !== undefined) {
        process.stderr.write(`Error: ${parsed.error}\n`);
        return 1;
      }
      process.stdout.write(CLI_USAGE_TEXT);
      return 0;
    }

    if (parsed.error !== undefined) {
      process.stderr.write(`Error: ${parsed.error}\n`);
      return 1;
    }

    if (parsed.command === 'botmatch') {
      const rules = getRulesById(parsed.rulesId);
      const result = runBotMatch({
        rules,
        whiteSpec: parsed.white,
        blackSpec: parsed.black,
        seed: parsed.seed,
      });

      const statusText = formatStatusText(result.status);
      process.stdout.write(renderBoard(result.game.position) + '\n');
      process.stdout.write(
        `Moves played: ${result.moveList.length}\nStatus: ${statusText}\n\n${result.pdn}`,
      );
      return 0;
    }

    if (parsed.command === 'replay') {
      if (!parsed.filePath) {
        process.stderr.write('Error: Missing file path for replay command\n');
        return 1;
      }
      const overrideRules = parsed.explicitRulesId
        ? getRulesById(parsed.explicitRulesId)
        : undefined;
      try {
        const result = replayFromFile(parsed.filePath, overrideRules);
        process.stdout.write(result.summaryText + '\n');
        return 0;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const suffix = parsed.explicitRulesId
          ? ` (using --rules ${parsed.explicitRulesId})`
          : '';
        process.stderr.write(`Error: ${msg}${suffix}\n`);
        return 1;
      }
    }

    if (parsed.command === 'play') {
      const rules = getRulesById(parsed.rulesId);
      await runPlaySession({
        rules,
        whiteSpec: parsed.white,
        blackSpec: parsed.black,
        seed: parsed.seed,
      });
      return 0;
    }

    process.stderr.write(`Unknown command '${parsed.command}'\n`);
    return 1;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    process.stderr.write(`Error: ${msg}\n`);
    return 1;
  }
}

const normalizedArgv1 =
  typeof process !== 'undefined' && process.argv[1]
    ? process.argv[1].replace(/\\/g, '/')
    : '';

const isMainModule =
  normalizedArgv1.endsWith('/cli/index.ts') ||
  normalizedArgv1.endsWith('/cli/index.js');

if (isMainModule) {
  runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
