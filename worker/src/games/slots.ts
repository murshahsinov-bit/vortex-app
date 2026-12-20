import { randomInt } from '../lib/rng';
import type { GameResult } from './types';

// 6 symbols with weights (higher weight = more common). Payouts for 3 of a kind.
const SYMBOLS = [
  { id: 'cherry',  icon: '🍒', weight: 30, payout: 2 },
  { id: 'lemon',   icon: '🍋', weight: 25, payout: 3 },
  { id: 'grape',   icon: '🍇', weight: 18, payout: 5 },
  { id: 'bell',    icon: '🔔', weight: 14, payout: 8 },
  { id: 'diamond', icon: '💎', weight: 9,  payout: 15 },
  { id: 'seven',   icon: '7️⃣', weight: 4,  payout: 40 },
] as const;

const totalWeight = SYMBOLS.reduce((s, x) => s + x.weight, 0);

function spinReel() {
  let r = randomInt(totalWeight);
  for (const sym of SYMBOLS) {
    r -= sym.weight;
    if (r < 0) return sym;
  }
  return SYMBOLS[0];
}

export function playSlots(betKopecks: number): GameResult {
  const reels = [spinReel(), spinReel(), spinReel()];
  const ids = reels.map((r) => r.id);
  let multiplier = 0;
  let winType: 'none' | 'three' | 'two_sevens' | 'pair' = 'none';

  if (ids[0] === ids[1] && ids[1] === ids[2]) {
    multiplier = reels[0].payout;
    winType = 'three';
  } else if (ids.filter((x) => x === 'seven').length === 2) {
    multiplier = 3; // two sevens consolation
    winType = 'two_sevens';
  } else if (ids[0] === ids[1] || ids[1] === ids[2] || ids[0] === ids[2]) {
    // small pair payout for non-cherry pairs to keep engagement, but modest
    const pairId = ids[0] === ids[1] ? ids[0] : ids[1] === ids[2] ? ids[1] : ids[0];
    const sym = SYMBOLS.find((s) => s.id === pairId)!;
    multiplier = sym.id === 'cherry' ? 1.2 : sym.id === 'lemon' ? 1.2 : 0;
    if (multiplier > 0) winType = 'pair';
  }

  // round payout to cents
  const payoutKopecks = Math.floor(betKopecks * multiplier);
  return {
    game: 'slots',
    betKopecks,
    payoutKopecks,
    multiplier,
    outcome: {
      reels: reels.map((r) => ({ id: r.id, icon: r.icon })),
      winType,
    },
  };
}
