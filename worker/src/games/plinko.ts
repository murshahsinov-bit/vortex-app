import { randomInt } from '../lib/rng';
import type { GameResult } from './types';

// Plinko: ball drops through rows of pegs. Each step left/right 50/50.
// Payout multipliers are set to approximate RTP ~96% (house edge 4%).
const TABLES: Record<number, number[]> = {
  8:  [5.6, 2.1, 1.1, 1.0, 0.5, 1.0, 1.1, 2.1, 5.6],
  10: [8.9, 3.0, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 3.0, 8.9],
  12: [10, 3, 1.6, 1.4, 1.1, 1.0, 0.5, 1.0, 1.1, 1.4, 1.6, 3, 10],
};

export function playPlinko(betKopecks: number, rows: number = 10): GameResult {
  if (![8,10,12].includes(rows)) throw new Error('Rows must be 8, 10, or 12');
  const table = TABLES[rows];
  // path: 0=left,1=right
  const path: number[] = [];
  let pos = 0; // number of rights
  for (let i=0;i<rows;i++){ const step = randomInt(2); path.push(step); pos += step; }
  const multiplier = table[pos];
  // apply 4% house edge by scaling (table already tuned roughly; scale to be safe)
  const finalMult = Math.floor(multiplier * 0.96 * 100) / 100;
  const payoutKopecks = Math.floor(betKopecks * finalMult);
  return { game:'plinko', betKopecks, payoutKopecks, multiplier: finalMult, outcome:{ rows, path, bucket: pos, rawMultiplier: multiplier } };
}
