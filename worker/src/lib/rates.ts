// Exchange rate cache (RUB per 1 crypto unit) using D1.
// Sources: CryptoBot getExchangeRates (if token) -> CoinGecko simple price fallback.

export type RateRow = { asset: string; rub_per_unit: number; source: string; updated_at: string };

const SUPPORTED = ['USDT','USDC','TON','BTC','ETH','LTC'] as const;
export type SupportedAsset = typeof SUPPORTED[number];
const TTL_MS = 10 * 60 * 1000; // 10 minutes

export function isSupportedAsset(a: string): a is SupportedAsset {
  return (SUPPORTED as readonly string[]).includes(a.toUpperCase());
}

export async function getRates(db: D1Database): Promise<Record<string, number>> {
  const { results } = await db.prepare('SELECT asset, rub_per_unit, updated_at FROM exchange_rates').all<RateRow>();
  const out: Record<string, number> = {};
  for (const r of (results || [])) out[r.asset.toUpperCase()] = Number(r.rub_per_unit);
  // defaults if table empty
  for (const [k,v] of Object.entries({ USDT:95, USDC:95, TON:520, BTC:8500000, ETH:320000, LTC:8500 })) if (!out[k]) out[k]=v;
  return out;
}

export async function getRate(db: D1Database, asset: string): Promise<number> {
  const rates = await getRates(db);
  const v = rates[asset.toUpperCase()];
  if (!v || !Number.isFinite(v) || v <= 0) throw new Error(`Rate unavailable for ${asset}`);
  return v;
}

async function fetchCoinGecko(): Promise<Record<string, number>> {
  // USDT/USDC approximated via USD
  const ids = 'bitcoin,ethereum,the-open-network,litecoin,tether,usd-coin';
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=rub`;
  const res = await fetch(url, { headers: { 'accept': 'application/json' } });
  if (!res.ok) throw new Error(`CoinGecko ${res.status}`);
  const data: any = await res.json();
  return {
    BTC: Number(data?.bitcoin?.rub),
    ETH: Number(data?.ethereum?.rub),
    TON: Number(data?.['the-open-network']?.rub),
    LTC: Number(data?.litecoin?.rub),
    USDT: Number(data?.tether?.rub),
    USDC: Number(data?.['usd-coin']?.rub),
  };
}

async function fetchCryptoBotRates(token: string): Promise<Record<string, number>> {
  const res = await fetch('https://pay.crypt.bot/api/getExchangeRates', { headers: { 'Crypto-Pay-API-Token': token } });
  if (!res.ok) throw new Error(`CryptoBot rates ${res.status}`);
  const data: any = await res.json();
  if (!data?.ok) throw new Error('CryptoBot rates not ok');
  // rates are pairs like {source:'TON', target:'RUB', rate:'520.12'}
  const out: Record<string, number> = {};
  for (const r of (data.result || [])) {
    if (r?.target === 'RUB' && isSupportedAsset(String(r.source))) {
      out[String(r.source).toUpperCase()] = Number(r.rate);
    }
  }
  return out;
}

export async function refreshRatesIfStale(db: D1Database, cryptoBotToken?: string): Promise<{ refreshed: boolean; rates: Record<string, number> }> {
  const { results } = await db.prepare('SELECT asset, rub_per_unit, updated_at FROM exchange_rates').all<RateRow>();
  const now = Date.now();
  let stale = true;
  if (results && results.length > 0) {
    const newest = Math.max(...results.map(r => new Date(r.updated_at + 'Z').getTime() || 0));
    stale = (now - newest) > TTL_MS;
  }
  const current = await getRates(db);
  if (!stale) return { refreshed: false, rates: current };

  let fresh: Record<string, number> = {};
  try {
    if (cryptoBotToken) fresh = await fetchCryptoBotRates(cryptoBotToken);
  } catch { /* fallback below */ }
  if (Object.keys(fresh).length < 3) {
    try { fresh = { ...fresh, ...await fetchCoinGecko() }; } catch { /* keep cached */ }
  }
  const merged = { ...current, ...Object.fromEntries(Object.entries(fresh).filter(([,v]) => Number.isFinite(v) && v > 0)) };
  const stmts = Object.entries(merged).filter(([k]) => isSupportedAsset(k)).map(([asset, rate]) =>
    db.prepare("INSERT INTO exchange_rates(asset, rub_per_unit, source, updated_at) VALUES (?,?,?,datetime('now')) ON CONFLICT(asset) DO UPDATE SET rub_per_unit=excluded.rub_per_unit, source=excluded.source, updated_at=excluded.updated_at")
      .bind(asset, rate, fresh[asset] ? (cryptoBotToken ? 'cryptobot/coingecko' : 'coingecko') : 'cache')
  );
  if (stmts.length) await db.batch(stmts);
  return { refreshed: Object.keys(fresh).length > 0, rates: merged };
}

export function cryptoToRub(cryptoAmount: number, rubPerUnit: number): number {
  return Math.round(cryptoAmount * rubPerUnit * 100); // kopecks
}
export function rubToCrypto(kopecks: number, rubPerUnit: number): number {
  if (rubPerUnit <= 0) throw new Error('Invalid rate');
  return (kopecks / 100) / rubPerUnit;
}
