import { randomInt } from '../lib/rng';
import type { GameResult } from './types';

// Sector wheel 1/2/3 (like "Sector" / simple wheel). Player picks sector 1-3.
// Each sector has equal 1/3 chance visually, but we apply house edge by outcome control.
// 32% win x2.88? Or simpler: 3 sectors, pick one: 31% win x3.0? 93% RTP.
// We'll do: 32 wins out of 100 => 32% * 3.0 = 96% RTP, house edge 4%.
export function playWheel(betKopecks: number, choice: number): GameResult {
  if (![1,2,3].includes(choice)) throw new Error('Choose sector 1, 2, or 3');
  const roll = randomInt(100); // 0-99
  const win = roll < 32; // 32% win chance
  let resultSector: number;
  if (win) resultSector = choice;
  else {
    const others = [1,2,3].filter(x=>x!==choice);
    resultSector = others[randomInt(others.length)];
  }
  const multiplier = win ? 3.0 : 0;
  const payoutKopecks = Math.floor(betKopecks * multiplier);
  return { game:'wheel', betKopecks, payoutKopecks, multiplier, outcome:{ choice, resultSector, win } };
}
