// Payment provider integrations: Crypto Pay (CryptoBot) and xRocket Pay.
// Secrets are passed in from env; never logged.

export type Provider = 'cryptobot' | 'xrocket';

export async function createCryptoBotInvoice(token: string, args: { asset: string; amount: string; description: string; payload: string; paidBtnUrl?: string }) {
  const res = await fetch('https://pay.crypt.bot/api/createInvoice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Crypto-Pay-API-Token': token },
    body: JSON.stringify({ currency_type: 'crypto', asset: args.asset, amount: args.amount, description: args.description, payload: args.payload, paid_btn_name: 'open', paid_btn_url: args.paidBtnUrl }),
  });
  const data: any = await res.json();
  if (!data.ok) throw new Error(data?.error?.name || data?.error?.code || 'CryptoBot createInvoice failed');
  return data.result;
}

export async function getCryptoBotInvoices(token: string, ids: string[]) {
  const url = new URL('https://pay.crypt.bot/api/getInvoices');
  url.searchParams.set('invoice_ids', ids.join(','));
  const res = await fetch(url.toString(), { headers: { 'Crypto-Pay-API-Token': token } });
  const data: any = await res.json();
  if (!data.ok) throw new Error('CryptoBot getInvoices failed');
  return data.result?.items || [];
}

export async function transferCryptoBot(token: string, args: { userId: number; asset: string; amount: string; spendId: string; comment?: string }) {
  const res = await fetch('https://pay.crypt.bot/api/transfer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Crypto-Pay-API-Token': token },
    body: JSON.stringify({ user_id: args.userId, asset: args.asset, amount: args.amount, spend_id: args.spendId, comment: args.comment, disable_send_notification: false }),
  });
  const data: any = await res.json();
  if (!data.ok) throw new Error(data?.error?.name || data?.error?.code || 'CryptoBot transfer failed');
  return data.result; // { transfer_id, ... }
}

export async function getCryptoBotExchangeRates(token: string) {
  const res = await fetch('https://pay.crypt.bot/api/getExchangeRates', { headers: { 'Crypto-Pay-API-Token': token } });
  const data: any = await res.json();
  if (!data.ok) throw new Error('CryptoBot rates failed');
  return data.result || [];
}

// ---- xRocket Pay ----
const XROCKET_API = 'https://pay.xrocket.tg';

export async function createXRocketInvoice(token: string, args: { amount: number; currency: string; description: string; payload?: string }) {
  const res = await fetch(`${XROCKET_API}/tg-invoices`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Rocket-Pay-Key': token },
    body: JSON.stringify({ amount: args.amount, minPayment: args.amount, numPayments: 1, currency: args.currency, description: args.description, hiddenMessage: 'Thanks for your deposit!', commentsEnabled: false, payload: args.payload, expiredIn: 3600 }),
  });
  const data: any = await res.json();
  if (!data?.success) throw new Error(data?.message || data?.errors?.[0]?.message || 'xRocket createInvoice failed');
  return data.data; // { id, link, ... }
}

export async function getXRocketInvoice(token: string, invoiceId: string|number) {
  const res = await fetch(`${XROCKET_API}/tg-invoices/${invoiceId}`, { headers: { 'Rocket-Pay-Key': token } });
  const data: any = await res.json();
  if (!data?.success) throw new Error('xRocket getInvoice failed');
  return data.data;
}

export async function transferXRocket(token: string, args: { tgUserId: number; currency: string; amount: number; transferId: string; description?: string }) {
  const res = await fetch(`${XROCKET_API}/app/transfer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Rocket-Pay-Key': token },
    body: JSON.stringify({ tgUserId: args.tgUserId, currency: args.currency, amount: args.amount, transferId: args.transferId, description: args.description }),
  });
  const data: any = await res.json();
  if (!data?.success) throw new Error(data?.message || data?.errors?.[0]?.message || 'xRocket transfer failed');
  return data.data;
}

export async function getXRocketCurrencies(token: string) {
  const res = await fetch(`${XROCKET_API}/app/currencies/available`, { headers: { 'Rocket-Pay-Key': token } });
  const data: any = await res.json();
  return data?.data || [];
}

// ---- webhook signature verification ----
export async function verifyCryptoBotWebhookSignature(bodyText: string, signature: string, token: string): Promise<boolean> {
  // Crypto Pay: signature = hex(HMAC_SHA256(sha256(token), body))
  if (!signature) return false;
  const enc = new TextEncoder();
  const tokenHash = await crypto.subtle.digest('SHA-256', enc.encode(token));
  const key = await crypto.subtle.importKey('raw', tokenHash, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(bodyText));
  const hex = Array.from(new Uint8Array(sig)).map(b=>b.toString(16).padStart(2,'0')).join('');
  // constant-time compare
  if (hex.length !== signature.length) return false;
  let out = 0; for (let i=0;i<hex.length;i++) out |= hex.charCodeAt(i) ^ signature.charCodeAt(i);
  return out === 0;
}

export async function verifyXRocketWebhookSignature(bodyText: string, signature: string, token: string): Promise<boolean> {
  // xRocket: Rocket-Pay-Signature = hex(HMAC_SHA256(token, body)) (common pattern). If verification fails, caller may fallback to invoice check.
  if (!signature) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(token), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(bodyText));
  const hex = Array.from(new Uint8Array(sig)).map(b=>b.toString(16).padStart(2,'0')).join('');
  if (hex.length !== signature.length) return false;
  let out = 0; for (let i=0;i<hex.length;i++) out |= hex.charCodeAt(i) ^ signature.charCodeAt(i);
  return out === 0;
}
