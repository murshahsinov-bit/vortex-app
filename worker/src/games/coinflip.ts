import { randomInt } from '../lib/rng';
import type { GameResult } from './types';

export type CoinSide = 'heads' | 'tails';

export function playCoinFlip(betKopecks: number, choice: CoinSide): GameResult {
  if (choice !== 'heads' && choice !== 'tails') throw new Error('Choice must be heads or tails');
  // 49% win / 51% lose, payout x2.00 => RTP 98%, house edge 2%
  const roll = randomInt(100); // 0..99
  const win = roll < 49;
  const result: CoinSide = win ? choice : (choice === 'heads' ? 'tails' : 'heads');
  const multiplier = win ? 2.0 : 0;
  const payoutKopecks = Math.floor(betKopecks * multiplier);
  return {
    game: 'coinflip',
    betKopecks,
    payoutKopecks,
    multiplier,
    outcome: { choice, result, win, roll },
  };
}
