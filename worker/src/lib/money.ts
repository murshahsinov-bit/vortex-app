export function toKopecks(amountRub: number): number {
  return Math.round(amountRub * 100);
}
export function fromKopecks(kopecks: number): number {
  return Math.round(kopecks) / 100;
}
export function fmtRub(kopecks: number): string {
  return `${fromKopecks(kopecks).toFixed(2)} ?`;
}
export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}
export function nowIso(): string {
  return new Date().toISOString();
}
export function parseStartRef(startParam?: string | null): string | null {
  if (!startParam) return null;
  const m = startParam.match(/^(?:ref_|ref)([A-Za-z0-9_-]+)$/);
  return m ? m[1] : null;
}
export function makeRefCode(telegramId: number | string): string {
  return `r${telegramId.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}
export function fmtCrypto(amount: number, asset: string): string {
  const decimals = ['BTC','ETH'].includes(asset) ? 8 : ['TON','LTC'].includes(asset) ? 4 : 2;
  return `${amount.toFixed(decimals)} ${asset}`;
}
