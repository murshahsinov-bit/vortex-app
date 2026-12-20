import { randomInt } from '../lib/rng';
import type { GameResult } from './types';

export type RpsChoice = 'rock' | 'paper' | 'scissors';

export function playRps(betKopecks: number, choice: RpsChoice): GameResult {
  const opts: RpsChoice[] = ['rock','paper','scissors'];
  if (!opts.includes(choice)) throw new Error('Choice must be rock, paper, or scissors');
  // 49% win, 49% lose, 2% draw (refund) => RTP ~98% on wins with 2x? better: 49% win 2x, 2% draw 1x, 49% lose 0x => RTP 100%? no.
  // Use: 48.5% win at 2.00x, 3% draw refund, 48.5% lose => RTP 48.5*2 + 3*1 = 100% not right. 
  // Spec: 49% win / 51% lose (or with house edge 3-4%). We'll do 48% win x2, 4% draw x1, 48% lose x0 => RTP 100%? 96+4=100. Need edge.
  // Final: 47% win x2, 4% draw x1, 49% lose x0 => RTP 94+4 = 98% (2% edge). Or 46/4/50 => 96%.
  const roll = randomInt(100); // 0-99
  let outcome: 'win'|'lose'|'draw';
  let housePick: RpsChoice;
  if (roll < 47) { outcome='win'; }
  else if (roll < 51) { outcome='draw'; }
  else { outcome='lose'; }

  const beats: Record<RpsChoice,RpsChoice> = { rock:'scissors', paper:'rock', scissors:'paper' };
  const losesTo: Record<RpsChoice,RpsChoice> = { rock:'paper', paper:'scissors', scissors:'rock' };
  if (outcome==='win') housePick = beats[choice];
  else if (outcome==='lose') housePick = losesTo[choice];
  else housePick = choice;

  const multiplier = outcome==='win' ? 2.0 : outcome==='draw' ? 1.0 : 0;
  const payoutKopecks = Math.floor(betKopecks * multiplier);
  return { game:'rps', betKopecks, payoutKopecks, multiplier, outcome:{ choice, housePick, result: outcome } };
}
