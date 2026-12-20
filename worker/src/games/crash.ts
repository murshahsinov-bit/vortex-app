import { randomFloat, randomId } from '../lib/rng';

export interface CrashRoundState {
  phase: 'betting' | 'running' | 'crashed';
  bettingEndsAt: number; // ms
  startedAt: number;     // ms
  crashPoint: number;    // multiplier where it crashes (secret until crashed)
  crashAt: number;       // ms timestamp when crash happens
  publicSeed: string;
}

const BETTING_MS = 6000;
const GROWTH_K = 0.00006; // controls curve speed; multiplier = exp(k * elapsedMs)

export function multiplierAt(elapsedMs: number): number {
  if (elapsedMs <= 0) return 1;
  return Math.floor(Math.exp(GROWTH_K * elapsedMs) * 100) / 100;
}

export function elapsedForMultiplier(mult: number): number {
  return Math.log(mult) / GROWTH_K;
}

export function generateCrashPoint(houseEdgePercent = 3.5): number {
  // House edge model:
  // - instant crash at 1.00x with probability = houseEdgePercent%
  // - otherwise multiplier = (1 - edge) / (1 - r), r in [0,1)
  // This yields ~houseEdgePercent% casino edge over distance.
  const edge = Math.min(0.15, Math.max(0.01, houseEdgePercent / 100));
  const r = randomFloat();
  if (r < edge) return 1.0;
  // use a fresh random for multiplier tail to avoid coupling to instant-crash branch
  const r2 = randomFloat();
  const point = (1 - edge) / (1 - r2);
  return Math.max(1.0, Math.floor(Math.min(point, 1000) * 100) / 100);
}

export function createCrashRound(now = Date.now()): CrashRoundState {
  const crashPoint = generateCrashPoint();
  const bettingEndsAt = now + BETTING_MS;
  const crashAt = bettingEndsAt + Math.max(0, elapsedForMultiplier(crashPoint));
  return {
    phase: 'betting',
    bettingEndsAt,
    startedAt: bettingEndsAt,
    crashPoint,
    crashAt,
    publicSeed: randomId(8),
  };
}

export function advanceRound(state: CrashRoundState, now = Date.now()): CrashRoundState {
  if (state.phase === 'crashed') return state;
  if (state.phase === 'betting' && now >= state.bettingEndsAt) {
    state.phase = 'running';
  }
  if (state.phase === 'running' && now >= state.crashAt) {
    state.phase = 'crashed';
  }
  return state;
}

export function currentMultiplier(state: CrashRoundState, now = Date.now()): number {
  if (state.phase === 'betting') return 1;
  const elapsed = Math.max(0, now - state.startedAt);
  const m = multiplierAt(elapsed);
  if (state.phase === 'crashed') return state.crashPoint;
  return Math.min(m, state.crashPoint);
}

export function publicRoundState(state: CrashRoundState, now = Date.now()) {
  const s = advanceRound({ ...state }, now);
  return {
    phase: s.phase,
    bettingEndsAt: s.bettingEndsAt,
    startedAt: s.startedAt,
    crashAt: s.phase === 'crashed' ? s.crashAt : undefined,
    crashPoint: s.phase === 'crashed' ? s.crashPoint : undefined,
    currentMultiplier: currentMultiplier(s, now),
    publicSeed: s.publicSeed,
    serverTime: now,
  };
}
