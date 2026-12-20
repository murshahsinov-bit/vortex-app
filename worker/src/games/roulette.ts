import { randomInt } from '../lib/rng';
import type { GameResult } from './types';

const RED = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);

export type RouletteBet =
  | { type: 'red' | 'black' }
  | { type: 'even' | 'odd' }
  | { type: 'low' | 'high' } // 1-18 / 19-36
  | { type: 'dozen'; value: 1 | 2 | 3 }
  | { type: 'number'; value: number }; // 0-36

export function playRoulette(betKopecks: number, bet: RouletteBet): GameResult {
  validateBet(bet);
  const roll = randomInt(37); // 0-36
  const isRed = RED.has(roll);
  const isBlack = roll !== 0 && !isRed;

  let win = false;
  let multiplier = 0;
  switch (bet.type) {
    case 'red': win = isRed; multiplier = 2; break;
    case 'black': win = isBlack; multiplier = 2; break;
    case 'even': win = roll !== 0 && roll % 2 === 0; multiplier = 2; break;
    case 'odd': win = roll % 2 === 1; multiplier = 2; break;
    case 'low': win = roll >= 1 && roll <= 18; multiplier = 2; break;
    case 'high': win = roll >= 19 && roll <= 36; multiplier = 2; break;
    case 'dozen': {
      const d = bet.value;
      win = (d === 1 && roll >= 1 && roll <= 12) || (d === 2 && roll >= 13 && roll <= 24) || (d === 3 && roll >= 25 && roll <= 36);
      multiplier = 3;
      break;
    }
    case 'number': win = roll === bet.value; multiplier = 36; break;
  }

  const payoutKopecks = win ? Math.floor(betKopecks * multiplier) : 0;
  return {
    game: 'roulette',
    betKopecks,
    payoutKopecks,
    multiplier: win ? multiplier : 0,
    outcome: { roll, color: roll === 0 ? 'green' : isRed ? 'red' : 'black', bet, win },
  };
}

function validateBet(bet: RouletteBet) {
  if (!bet || typeof bet !== 'object') throw new Error('Invalid bet');
  const t = (bet as any).type;
  if (['red','black','even','odd','low','high'].includes(t)) return;
  if (t === 'dozen' && [1,2,3].includes((bet as any).value)) return;
  if (t === 'number' && Number.isInteger((bet as any).value) && (bet as any).value >= 0 && (bet as any).value <= 36) return;
  throw new Error('Invalid roulette bet');
}
