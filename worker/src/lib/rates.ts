// Exchange rate cache (RUB per 1 crypto unit) using D1.
// Sources: CryptoBot getExchangeRates (if token) -> CoinGecko simple price -> Bybit spot fallback -> cached/defaults.

export type RateRow = { asset: string; rub_per_unit: number; source: string; updated_at: string };

const SUPPORTED = ['USDT','USDC','TON','BTC','ETH','LTC'] as const;
export type SupportedAsset = typeof SUPPORTED[number];
const TTL_MS = 10 * 60 * 1000; // 10 minutes

const DEFAULTS: Record<string, number> = { USDT: 95, USDC: 95, TON: 520, BTC: 8500000, ETH: 320000, LTC: 8500 };

export function isSupportedAsset(a: string): a is SupportedAsset {
  return (SUPPORTED as readonly string[]).includes(a.toUpperCase());
}

export async function getRates(db: D1Database): Promise<Record<string, number>> {
  const out: Record<string, number> = { ...DEFAULTS };
  try {
    const { results } = await db.prepare('SELECT asset, rub_per_unit, updated_at FROM exchange_rates').all<RateRow>();
    for (const r of (results || [])) {
      const v = Number(r.rub_per_unit);
      if (Number.isFinite(v) && v > 0) out[r.asset.toUpperCase()] = v;
    }
  } catch { /* use defaults */ }
  return out;
}

export async function getRate(db: D1Database, asset: string): Promise<number> {
  const rates = await getRates(db);
  const v = rates[asset.toUpperCase()];
  if (!v || !Number.isFinite(v) || v <= 0) throw new Error(`Rate unavailable for ${asset}`);
  return v;
}

async function fetchCoinGecko(): Promise<Record<string, number>> {
  const ids = 'bitcoin,ethereum,the-open-network,litecoin,tether,usd-coin';
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=rub`;
  const res = await fetch(url, { headers: { 'accept': 'application/json', 'user-agent': 'vortex-casino/1.0' } });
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
  const out: Record<string, number> = {};
  for (const r of (data.result || [])) {
    if (r?.target === 'RUB' && isSupportedAsset(String(r.source))) {
      out[String(r.source).toUpperCase()] = Number(r.rate);
    }
  }
  return out;
}

async function fetchBybitFallback(): Promise<Record<string, number>> {
  // Fallback: fetch USDT spot prices in USD from Bybit, then convert via USD->RUB.
  // USD->RUB approximated from a stable public source (CBR-like) with safe default.
  let usdRub = 90;
  try {
    const fx = await fetch('https://api.coingecko.com/api/v3/simple/price?ids=tether&vs_currencies=rub', { headers: { 'accept': 'application/json' } });
    if (fx.ok) {
      const d: any = await fx.json();
      const v = Number(d?.tether?.rub);
      if (Number.isFinite(v) && v > 40 && v < 300) usdRub = v;
    }
  } catch { /* keep default */ }

  const symbols = ['BTCUSDT','ETHUSDT','TONUSDT','LTCUSDT'];
  const out: Record<string, number> = { USDT: usdRub, USDC: usdRub };
  try {
    const url = 'https://api.bybit.com/v5/market/tickers?category=spot';
    const res = await fetch(url, { headers: { 'accept': 'application/json' } });
    if (res.ok) {
      const data: any = await res.json();
      const list: any[] = data?.result?.list || [];
      const map: Record<string, number> = {};
      for (const it of list) {
        const sym = String(it?.symbol || '');
        const price = Number(it?.lastPrice);
        if (Number.isFinite(price) && price > 0) map[sym] = price;
      }
      if (map['BTCUSDT']) out.BTC = map['BTCUSDT'] * usdRub;
      if (map['ETHUSDT']) out.ETH = map['ETHUSDT'] * usdRub;
      if (map['TONUSDT']) out.TON = map['TONUSDT'] * usdRub;
      if (map['LTCUSDT']) out.LTC = map['LTCUSDT'] * usdRub;
    }
  } catch { /* ignore */ }
  return out;
}

export async function refreshRatesIfStale(db: D1Database, cryptoBotToken?: string): Promise<{ refreshed: boolean; rates: Record<string, number> }> {
  const current = await getRates(db);
  let stale = true;
  try {
    const { results } = await db.prepare('SELECT asset, rub_per_unit, updated_at FROM exchange_rates').all<RateRow>();
    const now = Date.now();
    if (results && results.length > 0) {
      const newest = Math.max(...results.map(r => new Date((r.updated_at || '') + 'Z').getTime() || 0));
      stale = (now - newest) > TTL_MS;
    }
  } catch { stale = true; }

  // Always return something usable immediately.
  if (!stale) return { refreshed: false, rates: current };

  let fresh: Record<string, number> = {};
  try { if (cryptoBotToken) fresh = await fetchCryptoBotRates(cryptoBotToken); } catch { /* fallback */ }
  if (Object.keys(fresh).length < 3) {
    try { fresh = { ...fresh, ...await fetchCoinGecko() }; } catch { /* fallback */ }
  }
  if (Object.keys(fresh).length < 2) {
    try { fresh = { ...fresh, ...await fetchBybitFallback() }; } catch { /* fallback */ }
  }

  const merged: Record<string, number> = { ...DEFAULTS, ...current };
  for (const [k, v] of Object.entries(fresh)) {
    if (isSupportedAsset(k) && Number.isFinite(v) && v > 0) merged[k.toUpperCase()] = v;
  }

  try {
    const source = Object.keys(fresh).length > 0 ? (cryptoBotToken ? 'cryptobot/coingecko/bybit' : 'coingecko/bybit') : 'default/cache';
    const stmts = Object.entries(merged).filter(([k]) => isSupportedAsset(k)).map(([asset, rate]) =>
      db.prepare("INSERT INTO exchange_rates(asset, rub_per_unit, source, updated_at) VALUES (?,?,?,datetime('now')) ON CONFLICT(asset) DO UPDATE SET rub_per_unit=excluded.rub_per_unit, source=excluded.source, updated_at=excluded.updated_at")
        .bind(asset, rate, source)
    );
    if (stmts.length) await db.batch(stmts);
  } catch { /* ignore cache write errors */ }

  return { refreshed: Object.keys(fresh).length > 0, rates: merged };
}

export function cryptoToRub(cryptoAmount: number, rubPerUnit: number): number {
  return Math.round(cryptoAmount * rubPerUnit * 100); // kopecks
}
export function rubToCrypto(kopecks: number, rubPerUnit: number): number {
  if (rubPerUnit <= 0) throw new Error('Invalid rate');
  return (kopecks / 100) / rubPerUnit;
}
