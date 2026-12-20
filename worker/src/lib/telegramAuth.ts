// Telegram Mini App initData validation (HMAC-SHA256) for Cloudflare Workers.
// Based on https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app

export interface TelegramUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  photo_url?: string;
  language_code?: string;
  is_premium?: boolean;
}

export interface ValidatedInitData {
  user: TelegramUser;
  auth_date: number;
  query_id?: string;
  start_param?: string;
  hash: string;
  raw: Record<string, string>;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

async function hmacSha256(key: ArrayBuffer | Uint8Array | string, data: string): Promise<ArrayBuffer> {
  const enc = new TextEncoder();
  const keyData = typeof key === 'string' ? enc.encode(key) : key;
  const cryptoKey = await crypto.subtle.importKey('raw', keyData, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', cryptoKey, enc.encode(data));
}

async function hmacSha256Hex(key: ArrayBuffer | Uint8Array | string, data: string): Promise<string> {
  const sig = await hmacSha256(key, data);
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function validateInitData(initData: string, botToken: string, maxAgeSeconds = 86400): Promise<ValidatedInitData | null> {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;

  const data: Record<string, string> = {};
  for (const [k, v] of params.entries()) data[k] = v;

  const pairs: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    pairs.push(`${key}=${value}`);
  }
  pairs.sort();
  const dataCheckString = pairs.join('\n');

  // secret_key = HMAC_SHA256("WebAppData", bot_token)
  const secretKey = await hmacSha256('WebAppData', botToken);
  const calculatedHash = await hmacSha256Hex(secretKey, dataCheckString);

  if (!timingSafeEqual(calculatedHash, hash)) return null;

  const authDate = Number(params.get('auth_date') || '0');
  if (!authDate) return null;
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - authDate) > maxAgeSeconds) return null;

  const userStr = params.get('user');
  if (!userStr) return null;
  let user: TelegramUser;
  try {
    user = JSON.parse(userStr);
  } catch {
    return null;
  }
  if (!user || typeof user.id !== 'number') return null;

  return {
    user,
    auth_date: authDate,
    query_id: params.get('query_id') || undefined,
    start_param: params.get('start_param') || undefined,
    hash,
    raw: data,
  };
}
