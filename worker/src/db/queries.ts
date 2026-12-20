import { makeRefCode, nowIso } from '../lib/money';

export interface DbUser {
  id: number;
  telegram_id: string;
  username: string | null;
  first_name: string | null;
  last_name: string | null;
  photo_url: string | null;
  language_code: string;
  full_name: string | null;
  birth_date: string | null;
  country_code: string | null;
  phone_number: string | null;
  is_verified: number;
  verification_code: string | null;
  code_expires_at: string | null;
  terms_accepted: number;
  terms_accepted_at: string | null;
  excluded_until: string | null;
  client_seed: string | null;
  server_seed_hash: string | null;
  nonce: number;
  balance_kopecks: number;
  bonus_balance_kopecks: number;
  ref_code: string;
  referred_by: string | null;
  is_admin: number;
  is_banned: number;
  created_at: string;
  last_seen_at: string;
}

export async function getUserByTelegramId(db: D1Database, telegramId: string): Promise<DbUser | null> {
  return db.prepare('SELECT * FROM users WHERE telegram_id = ?').bind(telegramId).first<DbUser>();
}

export async function getUserById(db: D1Database, id: number): Promise<DbUser | null> {
  return db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<DbUser>();
}

export async function createOrUpdateUser(db: D1Database, tg: { id: number; username?: string; first_name?: string; last_name?: string; photo_url?: string }, refCodeFromStart?: string | null): Promise<DbUser> {
  const telegramId = String(tg.id);
  const existing = await getUserByTelegramId(db, telegramId);
  if (existing) {
    await db.prepare(`UPDATE users SET username=?, first_name=?, last_name=?, photo_url=?, last_seen_at=datetime('now') WHERE telegram_id=?`)
      .bind(tg.username || null, tg.first_name || null, tg.last_name || null, tg.photo_url || null, telegramId).run();
    return (await getUserByTelegramId(db, telegramId))!;
  }

  const refCode = makeRefCode(tg.id);
  let referredBy: string | null = null;
  if (refCodeFromStart) {
    const refUser = await db.prepare('SELECT telegram_id, ref_code FROM users WHERE ref_code = ?').bind(refCodeFromStart).first<{ telegram_id: string; ref_code: string }>();
    if (refUser && refUser.telegram_id !== telegramId) referredBy = refUser.ref_code;
  }

  await db.prepare(`INSERT INTO users (telegram_id, username, first_name, last_name, photo_url, balance_kopecks, ref_code, referred_by, is_admin)
    VALUES (?, ?, ?, ?, ?, 0, ?, ?, 0)`)
    .bind(telegramId, tg.username || null, tg.first_name || null, tg.last_name || null, tg.photo_url || null, refCode, referredBy).run();

  const created = (await getUserByTelegramId(db, telegramId))!;

  // referral bonus (RUB kopecks). Configurable via app_settings.ref_bonus_kopecks.
  if (referredBy) {
    const referrer = await db.prepare('SELECT id, telegram_id FROM users WHERE ref_code = ?').bind(referredBy).first<{ id: number; telegram_id: string }>();
    if (referrer) {
      const setting = await db.prepare("SELECT value FROM app_settings WHERE key='ref_bonus_kopecks'").first<{ value: string }>();
      const bonus = Math.max(0, parseInt(setting?.value || '5000', 10) || 5000); // default 50 RUB
      if (bonus > 0) {
        await db.batch([
          db.prepare('INSERT OR IGNORE INTO referrals (referrer_id, referred_id, bonus_kopecks) VALUES (?, ?, ?)').bind(referrer.id, created.id, bonus),
          db.prepare('UPDATE users SET balance_kopecks = balance_kopecks + ? WHERE id = ?').bind(bonus, referrer.id),
          db.prepare(`INSERT INTO transactions (user_id, type, amount_kopecks, currency, status, provider, meta_json) VALUES (?, 'ref_bonus', ?, 'RUB', 'confirmed', 'system', ?)`)
            .bind(referrer.id, bonus, JSON.stringify({ fromTelegramId: telegramId })),
        ]);
      }
    }
  }

  return created;
}

export async function adjustBalance(db: D1Database, userId: number, deltaKopecks: number): Promise<number> {
  // atomic update; returns new balance
  const row = await db.prepare(`UPDATE users SET balance_kopecks = balance_kopecks + ? WHERE id = ? AND balance_kopecks + ? >= 0 RETURNING balance_kopecks`)
    .bind(deltaKopecks, userId, deltaKopecks).first<{ balance_kopecks: number }>();
  if (!row) throw new Error('Insufficient balance or user not found');
  return row.balance_kopecks;
}

export async function getBalance(db: D1Database, userId: number): Promise<number> {
  const row = await db.prepare('SELECT balance_kopecks FROM users WHERE id = ?').bind(userId).first<{ balance_kopecks: number }>();
  if (!row) throw new Error('User not found');
  return row.balance_kopecks;
}

export async function recordTransaction(db: D1Database, args: {
  userId: number; type: string; amountKopecks: number; currency?: string; status?: string; provider?: string | null; providerRef?: string | null; meta?: unknown;
}) {
  await db.prepare(`INSERT INTO transactions (user_id, type, amount_kopecks, currency, status, provider, provider_ref, meta_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(args.userId, args.type, args.amountKopecks, args.currency || 'RUB', args.status || 'confirmed', args.provider || null, args.providerRef || null, args.meta ? JSON.stringify(args.meta) : null)
    .run();
}

export async function recordBet(db: D1Database, args: { userId: number; game: string; betKopecks: number; multiplier: number; payoutKopecks: number; result: unknown; }) {
  const profit = args.payoutKopecks - args.betKopecks;
  await db.prepare(`INSERT INTO bets_history (user_id, game, bet_kopecks, multiplier, payout_kopecks, profit_kopecks, result_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(args.userId, args.game, args.betKopecks, args.multiplier, args.payoutKopecks, profit, JSON.stringify(args.result)).run();
}

export async function listBets(db: D1Database, userId: number, limit = 20) {
  const { results } = await db.prepare('SELECT * FROM bets_history WHERE user_id = ? ORDER BY id DESC LIMIT ?').bind(userId, limit).all();
  return results || [];
}

export async function listTransactions(db: D1Database, userId: number, limit = 30) {
  const { results } = await db.prepare('SELECT * FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT ?').bind(userId, limit).all();
  return results || [];
}

export async function getStats(db: D1Database) {
  const users = await db.prepare('SELECT COUNT(*) as c FROM users').first<{ c: number }>();
  const bets = await db.prepare('SELECT COUNT(*) as c, COALESCE(SUM(bet_kopecks),0) as wagered, COALESCE(SUM(payout_kopecks),0) as paid FROM bets_history').first<{ c: number; wagered: number; paid: number }>();
  const deposits = await db.prepare("SELECT COALESCE(SUM(amount_kopecks),0) as s FROM transactions WHERE type='deposit' AND status='confirmed'").first<{ s: number }>();
  const withdrawals = await db.prepare("SELECT COALESCE(SUM(amount_kopecks),0) as s FROM transactions WHERE type='withdraw' AND status IN ('confirmed','pending')").first<{ s: number }>();
  return {
    users: users?.c || 0,
    bets: bets?.c || 0,
    wageredKopecks: bets?.wagered || 0,
    paidKopecks: bets?.paid || 0,
    depositsKopecks: deposits?.s || 0,
    withdrawalsKopecks: withdrawals?.s || 0,
    ggrKopecks: (bets?.wagered || 0) - (bets?.paid || 0),
  };
}

export async function createWithdrawal(db: D1Database, args: { userId: number; amountKopecks: number; currency: string; network: string; address: string; }) {
  const res = await db.prepare(`INSERT INTO withdrawals (user_id, amount_kopecks, currency, network, address, status) VALUES (?, ?, ?, ?, ?, 'pending') RETURNING id`)
    .bind(args.userId, args.amountKopecks, args.currency, args.network, args.address).first<{ id: number }>();
  return res?.id;
}

export async function getWithdrawal(db: D1Database, id: number) {
  return db.prepare('SELECT w.*, u.telegram_id, u.username FROM withdrawals w JOIN users u ON u.id = w.user_id WHERE w.id = ?').bind(id).first<any>();
}

export async function setWithdrawalStatus(db: D1Database, id: number, status: string, adminNote?: string, txHash?: string) {
  await db.prepare(`UPDATE withdrawals SET status=?, admin_note=COALESCE(?, admin_note), tx_hash=COALESCE(?, tx_hash), processed_at=datetime('now') WHERE id=?`)
    .bind(status, adminNote || null, txHash || null, id).run();
}

export async function getSetting(db: D1Database, key: string, fallback: string): Promise<string> {
  const row = await db.prepare('SELECT value FROM app_settings WHERE key=?').bind(key).first<{ value: string }>();
  return row?.value ?? fallback;
}
export async function getSettingInt(db: D1Database, key: string, fallback: number): Promise<number> {
  const v = parseInt(await getSetting(db, key, String(fallback)), 10);
  return Number.isFinite(v) ? v : fallback;
}
export async function setSetting(db: D1Database, key: string, value: string) {
  await db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES (?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at").bind(key, value).run();
}
export async function listSettings(db: D1Database) {
  const { results } = await db.prepare('SELECT key, value, updated_at FROM app_settings ORDER BY key').all();
  return results || [];
}
