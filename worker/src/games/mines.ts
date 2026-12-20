import { randomInt } from '../lib/rng';

export interface MinesState {
  mines: number[];      // indices 0-24
  revealed: number[];   // safe revealed indices
  minesCount: number;
  betKopecks: number;
  over: boolean;
  cashedOut: boolean;
}

export function createMinesState(betKopecks: number, minesCount: number): MinesState {
  if (!Number.isInteger(minesCount) || minesCount < 2 || minesCount > 24) {
    throw new Error('Mines count must be between 2 and 24');
  }
  const indices = Array.from({ length: 25 }, (_, i) => i);
  // Fisher-Yates shuffle pick first N
  for (let i = indices.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return {
    mines: indices.slice(0, minesCount).sort((a, b) => a - b),
    revealed: [],
    minesCount,
    betKopecks,
    over: false,
    cashedOut: false,
  };
}

export function minesMultiplier(minesCount: number, safeRevealed: number): number {
  // Probability of surviving k picks without hitting a mine: C(25-mines, k) / C(25, k)
  // Multiplier = (1 / prob) * (1 - houseEdge)
  if (safeRevealed <= 0) return 1;
  const total = 25;
  const safe = total - minesCount;
  let prob = 1;
  for (let i = 0; i < safeRevealed; i++) {
    prob *= (safe - i) / (total - i);
  }
  const fair = 1 / prob;
  const houseEdge = 0.04; // 4% house edge => RTP ~96%
  return Math.floor(fair * (1 - houseEdge) * 100) / 100;
}

export function revealTile(state: MinesState, tileIndex: number): { state: MinesState; hitMine: boolean; multiplier: number; payoutKopecks: number } {
  if (state.over) throw new Error('Game is already over');
  if (!Number.isInteger(tileIndex) || tileIndex < 0 || tileIndex > 24) throw new Error('Invalid tile');
  if (state.revealed.includes(tileIndex)) throw new Error('Tile already revealed');

  if (state.mines.includes(tileIndex)) {
    state.over = true;
    return { state, hitMine: true, multiplier: 0, payoutKopecks: 0 };
  }

  state.revealed.push(tileIndex);
  const multiplier = minesMultiplier(state.minesCount, state.revealed.length);
  const payoutKopecks = Math.floor(state.betKopecks * multiplier);

  // Auto-cashout if all safe tiles revealed
  const maxSafe = 25 - state.minesCount;
  if (state.revealed.length >= maxSafe) {
    state.over = true;
    state.cashedOut = true;
  }

  return { state, hitMine: false, multiplier, payoutKopecks };
}

export function cashoutMines(state: MinesState): { multiplier: number; payoutKopecks: number } {
  if (state.over) throw new Error('Game is already over');
  if (state.revealed.length === 0) throw new Error('Reveal at least one tile before cashout');
  const multiplier = minesMultiplier(state.minesCount, state.revealed.length);
  const payoutKopecks = Math.floor(state.betKopecks * multiplier);
  state.over = true;
  state.cashedOut = true;
  return { multiplier, payoutKopecks };
}
