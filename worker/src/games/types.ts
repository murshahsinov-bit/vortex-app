export interface GameResult {
  game: string;
  betKopecks: number;
  payoutKopecks: number;
  multiplier: number;
  outcome: unknown; // game-specific details for client
}

export function assertBet(betKopecks: number, min: number, max: number, balanceKopecks: number) {
  if (!Number.isFinite(betKopecks) || betKopecks <= 0) throw new Error('Invalid bet amount');
  if (betKopecks < min) throw new Error(`Minimum bet is ${(min / 100).toFixed(2)}`);
  if (betKopecks > max) throw new Error(`Maximum bet is ${(max / 100).toFixed(2)}`);
  if (betKopecks > balanceKopecks) throw new Error('Insufficient balance');
}
