import * as fs from 'node:fs';
import { replayPdn } from '../../notation/pdn/parser.js';
import { GameStatus, Position, Rules } from '../../rules/types.js';
import { renderBoard } from '../renderer.js';

export interface ReplayStep {
  readonly plyIndex: number;
  readonly moveText: string;
  readonly positionAfter: Position;
}

export interface ReplayResult {
  readonly rules: Rules;
  readonly steps: readonly ReplayStep[];
  readonly finalStatus: GameStatus;
  readonly summaryText: string;
}

export function replayFromPdnText(
  pdnText: string,
  overrideRules?: Rules,
): ReplayResult {
  const replayed = replayPdn(pdnText, overrideRules);
  const logLines: string[] = [];

  logLines.push(
    `Replaying game (${replayed.rules.id}): ${replayed.steps.length} half-moves`,
  );

  for (let i = 0; i < replayed.steps.length; i++) {
    const step = replayed.steps[i];
    logLines.push(`Ply ${step.plyIndex}: ${step.moveText}`);
  }

  logLines.push('');
  logLines.push(renderBoard(replayed.finalPosition));

  const finalStatus = replayed.finalStatus;
  if (finalStatus.kind === 'win') {
    logLines.push(`Final status: ${finalStatus.winner} wins`);
  } else if (finalStatus.kind === 'draw') {
    logLines.push(`Final status: draw (${finalStatus.reason})`);
  } else {
    logLines.push('Final status: ongoing');
  }

  return {
    rules: replayed.rules,
    steps: replayed.steps,
    finalStatus,
    summaryText: logLines.join('\n'),
  };
}

export function replayFromFile(
  filePath: string,
  overrideRules?: Rules,
): ReplayResult {
  const content = fs.readFileSync(filePath, 'utf-8');
  return replayFromPdnText(content, overrideRules);
}
