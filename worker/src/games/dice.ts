import { randomInt } from '../lib/rng';
import type { GameResult } from './types';

export type DiceMode = 'over' | 'under' | 'exact';

// Fair dice 1-6. Payouts based on probability with ~3% house edge.
export function playDice(betKopecks: number, mode: DiceMode, target: number): GameResult {
  if (!Number.isInteger(target) || target < 1 || target > 6) throw new Error('Target must be 1-6');
  if (!['over', 'under', 'exact'].includes(mode)) throw new Error('Invalid mode');

  // Validate target makes sense
  if (mode === 'over' && target >= 6) throw new Error('Target for "over" must be 1-5');
  if (mode === 'under' && target <= 1) throw new Error('Target for "under" must be 2-6');

  const roll = randomInt(6) + 1; // 1-6
  let win = false;
  let probability = 0;
  if (mode === 'over') { win = roll > target; probability = (6 - target) / 6; }
  if (mode === 'under') { win = roll < target; probability = (target - 1) / 6; }
  if (mode === 'exact') { win = roll === target; probability = 1 / 6; }

  const fairMultiplier = 1 / probability;
  const multiplier = win ? Math.floor(fairMultiplier * 0.97 * 100) / 100 : 0; // 3% house edge
  const payoutKopecks = Math.floor(betKopecks * multiplier);
  return {
    game: 'dice',
    betKopecks,
    payoutKopecks,
    multiplier,
    outcome: { roll, mode, target, win },
  };
}
