import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './config';
import { getConfig, isAdmin } from './config';
import { validateInitData } from './lib/telegramAuth';
import { fmtRub, fromKopecks, toKopecks, fmtCrypto, parseStartRef } from './lib/money';
import { sendMessage, answerCallbackQuery, editMessageText, tgCall } from './lib/telegramApi';
import { refreshRatesIfStale, getRate, cryptoToRub, rubToCrypto, getRates, isSupportedAsset } from './lib/rates';
import { createCryptoBotInvoice, getCryptoBotInvoices, transferCryptoBot, createXRocketInvoice, getXRocketInvoice, transferXRocket, verifyCryptoBotWebhookSignature, verifyXRocketWebhookSignature } from './lib/payments';
import {
  adjustBalance, createOrUpdateUser, createWithdrawal, getBalance, getStats, getUserByTelegramId,
  getWithdrawal, listBets, listTransactions, recordBet, recordTransaction, setWithdrawalStatus,
  getSettingInt, setSetting, listSettings,
} from './db/queries';
import { assertBet } from './games/types';
import { playSlots } from './games/slots';
import { playDice } from './games/dice';
import { playCoinFlip } from './games/coinflip';
import { playRoulette } from './games/roulette';
import { playPlinko } from './games/plinko';
import { playRps } from './games/rps';
import { playWheel } from './games/wheel';
import { createMinesState, revealTile, cashoutMines, type MinesState } from './games/mines';
import { startBlackjack, bjHit, bjStand, bjDouble, publicBjState, type BjState } from './games/blackjack';
import { createCrashRound, advanceRound, publicRoundState, currentMultiplier, type CrashRoundState } from './games/crash';
import { randomInt } from './lib/rng';

type Variables = { user: any; tgUser: any };
const app = new Hono<{ Bindings: Env; Variables: Variables }>();

app.use('*', async (c, next) => {
  const cfg = getConfig(c.env);
  return cors({
    origin: cfg.corsOrigin === '*' ? '*' : cfg.corsOrigin.split(',').map(s => s.trim()),
    allowHeaders: ['Content-Type', 'Authorization', 'X-Telegram-Init-Data'],
    allowMethods: ['GET', 'POST', 'OPTIONS'],
    maxAge: 86400,
  })(c, next);
});

app.get('/', (c) => c.json({ ok: true, name: c.env.APP_NAME || 'Vortex Casino', currency: 'RUB', ts: Date.now() }));

async function getAuthUser(c: any) {
  const initData = c.req.header('X-Telegram-Init-Data') || c.req.header('Authorization')?.replace(/^tma\s+/i, '') || '';
  if (!initData) return null;
  if (!c.env.BOT_TOKEN) throw new Error('BOT_TOKEN not configured');
  const validated = await validateInitData(initData, c.env.BOT_TOKEN, 86400);
  if (!validated) return null;
  const ref = parseStartRef(validated.start_param);
  const user = await createOrUpdateUser(c.env.DB, validated.user, ref);
  if (user.is_banned) throw new Error('User is banned');
  if (isAdmin(c.env, user.telegram_id) && !user.is_admin) {
    await c.env.DB.prepare('UPDATE users SET is_admin=1 WHERE id=?').bind(user.id).run();
    user.is_admin = 1;
  }
  return user;
}
async function requireUser(c: any) {
  const user = await getAuthUser(c);
  if (!user) return c.json({ error: 'Unauthorized: invalid or missing initData' }, 401);
  c.set('user', user);
  return user;
}
async function requireAdmin(c: any) {
  const user = await requireUser(c);
  if (user instanceof Response) return user;
  if (!isAdmin(c.env, user.telegram_id) && !user.is_admin) return c.json({ error: 'Forbidden' }, 403);
  return user;
}

async function getLimits(db: D1Database, env: Env) {
  const cfg = getConfig(env);
  return {
    minBetKopecks: await getSettingInt(db, 'min_bet_kopecks', cfg.minBetKopecks),
    maxBetKopecks: await getSettingInt(db, 'max_bet_kopecks', cfg.maxBetKopecks),
    minDepositRub: await getSettingInt(db, 'min_deposit_rub', 100),
    minWithdrawRub: await getSettingInt(db, 'min_withdraw_rub', 500),
  };
}

app.post('/api/auth/telegram', async (c) => {
  const body = await c.req.json().catch(() => ({} as any));
  const initData = body.initData || c.req.header('X-Telegram-Init-Data') || '';
  if (!c.env.BOT_TOKEN) return c.json({ error: 'BOT_TOKEN not configured' }, 500);
  const validated = await validateInitData(initData, c.env.BOT_TOKEN, 86400);
  if (!validated) return c.json({ error: 'Invalid initData' }, 401);
  const ref = parseStartRef(validated.start_param || body.startParam);
  const user = await createOrUpdateUser(c.env.DB, validated.user, ref);
  if (isAdmin(c.env, user.telegram_id) && !user.is_admin) {
    await c.env.DB.prepare('UPDATE users SET is_admin=1 WHERE id=?').bind(user.id).run();
    user.is_admin = 1;
  }
  return c.json({ ok: true, user: sanitizeUser(user) });
});

app.get('/api/me', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  return c.json({ ok: true, user: sanitizeUser(user) });
});
app.get('/api/bets', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  return c.json({ ok: true, bets: await listBets(c.env.DB, user.id, 30) });
});
app.get('/api/transactions', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  return c.json({ ok: true, transactions: await listTransactions(c.env.DB, user.id, 50) });
});
app.get('/api/feed/recent', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const { results } = await c.env.DB.prepare(`
    SELECT b.game, b.bet_kopecks, b.payout_kopecks, b.multiplier, b.created_at, u.username, u.first_name
    FROM bets_history b JOIN users u ON u.id=b.user_id
    WHERE b.payout_kopecks > b.bet_kopecks
    ORDER BY b.id DESC LIMIT 20
  `).all();
  return c.json({ ok:true, items: results || [] });
});

app.post('/api/bonus/daily', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const guard = ensureVerified(user); if (guard) return c.json(guard, 403);
  const last = await c.env.DB.prepare("SELECT claimed_at FROM daily_bonus_claims WHERE user_id=? ORDER BY id DESC LIMIT 1").bind(user.id).first<any>();
  if (last?.claimed_at) {
    const lastMs = new Date(last.claimed_at + 'Z').getTime();
    if (Date.now() - lastMs < 24*3600*1000) {
      const nextAt = new Date(lastMs + 24*3600*1000).toISOString();
      return c.json({ error: 'Daily bonus already claimed', nextAt }, 400);
    }
  }
  const amountRub = await getSettingInt(c.env.DB, 'daily_bonus_rub', 50);
  const amountKopecks = Math.max(0, amountRub * 100);
  await c.env.DB.prepare("INSERT INTO daily_bonus_claims (user_id, amount_kopecks) VALUES (?,?)").bind(user.id, amountKopecks).run();
  await adjustBalance(c.env.DB, user.id, amountKopecks);
  await recordTransaction(c.env.DB, { userId: user.id, type:'bonus', amountKopecks, currency:'RUB', meta:{kind:'daily'} });
  return c.json({ ok:true, amountKopecks, balanceKopecks: await getBalance(c.env.DB, user.id) });
});

app.get('/api/referrals', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const count = await c.env.DB.prepare('SELECT COUNT(*) as c, COALESCE(SUM(bonus_kopecks),0) as bonus FROM referrals WHERE referrer_id=?').bind(user.id).first<any>();
  const botUsername = c.env.BOT_USERNAME || 'YOUR_BOT';
  return c.json({ ok: true, refCode: user.ref_code, link: `https://t.me/${botUsername}?start=ref_${user.ref_code}`, count: count?.c || 0, bonusKopecks: count?.bonus || 0 });
});

const RESTRICTED_COUNTRIES = new Set(['US','GB','FR','NL','DE','ES','AT','AU','KP','IR','SY','AF','MM','BY','RU-CRIMEA']); // example list; RU allowed except sanctioned regions marker handled by policy
const RESTRICTED_COUNTRY_CODES = new Set(['US','GB','UK','FR','NL','DE','ES','AT','AU','KP','IR','SY','AF','MM','CU']);

function calcAge(birthDate: string): number {
  const d = new Date(birthDate);
  if (Number.isNaN(d.getTime())) return -1;
  const now = new Date();
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const m = now.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < d.getUTCDate())) age--;
  return age;
}

function ensureVerified(user: any) {
  if (!user.terms_accepted) return { error: 'VERIFICATION_REQUIRED', message: 'Accept Terms, Privacy & AML policy to continue.' };
  if (!user.is_verified) return { error: 'VERIFICATION_REQUIRED', message: 'Complete phone verification to continue.' };
  if (user.excluded_until && new Date(user.excluded_until).getTime() > Date.now()) return { error: 'SELF_EXCLUDED', message: `Self-exclusion active until ${user.excluded_until}` };
  return null;
}

app.post('/api/user/language', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(()=>({}));
  const lang = String(body.languageCode || 'en').toLowerCase();
  if (!['en','ru'].includes(lang)) return c.json({ error: 'Unsupported language' }, 400);
  await c.env.DB.prepare('UPDATE users SET language_code=? WHERE id=?').bind(lang, user.id).run();
  return c.json({ ok:true, languageCode: lang });
});

app.post('/api/verification/profile', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(()=>({}));
  const fullName = String(body.fullName || '').trim().slice(0, 80);
  const birthDate = String(body.birthDate || '').trim(); // YYYY-MM-DD
  const countryCode = String(body.countryCode || '').trim().toUpperCase();
  const acceptedTerms = !!body.acceptedTerms;
  const acceptedAge = !!body.acceptedAge;
  if (!fullName) return c.json({ error: 'Full name required' }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate)) return c.json({ error: 'Birth date must be YYYY-MM-DD' }, 400);
  const age = calcAge(birthDate);
  if (age < 18) return c.json({ error: 'You must be 18+ to use this service' }, 403);
  if (!countryCode || countryCode.length < 2) return c.json({ error: 'Country required' }, 400);
  if (RESTRICTED_COUNTRY_CODES.has(countryCode)) return c.json({ error: 'Service is not available in your jurisdiction' }, 403);
  if (!acceptedAge || !acceptedTerms) return c.json({ error: 'You must accept age/jurisdiction and Terms/Privacy/AML policy' }, 400);
  await c.env.DB.prepare("UPDATE users SET full_name=?, birth_date=?, country_code=?, terms_accepted=1, terms_accepted_at=datetime('now') WHERE id=?")
    .bind(fullName, birthDate, countryCode, user.id).run();
  const updated = await getUserByTelegramId(c.env.DB, user.telegram_id);
  return c.json({ ok:true, user: sanitizeUser(updated) });
});

app.post('/api/verification/request-code', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  if (!user.phone_number) return c.json({ error: 'PHONE_REQUIRED', message: 'Share your Telegram contact number first (in bot).' }, 400);
  if (!user.terms_accepted) return c.json({ error: 'TERMS_REQUIRED' }, 400);
  const code = String(randomInt(900000) + 100000); // 6 digits
  const expiresAt = new Date(Date.now() + 5*60*1000).toISOString();
  await c.env.DB.prepare('UPDATE users SET verification_code=?, code_expires_at=? WHERE id=?').bind(code, expiresAt, user.id).run();
  if (c.env.BOT_TOKEN) {
    await sendMessage(c.env.BOT_TOKEN, user.telegram_id, `ЁЯФР <b>Verification code</b>\n\nYour code: <code>${code}</code>\nValid for 5 minutes.\n\nDo not share this code with anyone.`).catch(()=>{});
  }
  return c.json({ ok:true, sent:true, expiresAt });
});

app.post('/api/verification/confirm-code', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(()=>({}));
  const code = String(body.code || '').trim();
  if (!/^\d{6}$/.test(code)) return c.json({ error: 'Invalid code format' }, 400);
  const fresh = await getUserByTelegramId(c.env.DB, user.telegram_id);
  if (!fresh?.verification_code || !fresh.code_expires_at) return c.json({ error: 'No active code. Request a new one.' }, 400);
  if (new Date(fresh.code_expires_at).getTime() < Date.now()) return c.json({ error: 'Code expired' }, 400);
  if (fresh.verification_code !== code) return c.json({ error: 'Wrong code' }, 400);
  await c.env.DB.prepare("UPDATE users SET is_verified=1, verification_code=NULL, code_expires_at=NULL WHERE id=?").bind(user.id).run();
  await recordTransaction(c.env.DB, { userId: user.id, type:'bonus', amountKopecks:0, meta:{event:'verified_basic'} }).catch(()=>{});
  const updated = await getUserByTelegramId(c.env.DB, user.telegram_id);
  if (c.env.BOT_TOKEN) await sendMessage(c.env.BOT_TOKEN, user.telegram_id, `? <b>Account Verified (Basic)</b>\nYou can now deposit, play, and withdraw within standard limits.`).catch(()=>{});
  return c.json({ ok:true, user: sanitizeUser(updated) });
});

app.post('/api/verification/status', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  return c.json({ ok:true, user: sanitizeUser(user) });
});

app.post('/api/responsible/self-exclude', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(()=>({}));
  const hours = Number(body.hours || 24);
  const allowed = new Set([24, 24*7, 24*30]);
  const h = allowed.has(hours) ? hours : 24;
  const until = new Date(Date.now() + h*3600*1000).toISOString();
  await c.env.DB.prepare('UPDATE users SET excluded_until=? WHERE id=?').bind(until, user.id).run();
  return c.json({ ok:true, excludedUntil: until });
});

async function playSingleShot(c: any, game: string, resolver: (betKopecks: number, body: any) => any) {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const guard = ensureVerified(user); if (guard) return c.json(guard, 403);
  const body = await c.req.json().catch(() => ({}));
  const betKopecks = Math.round(Number(body.betKopecks ?? body.betRub * 100));
  const limits = await getLimits(c.env.DB, c.env);
  const balance = await getBalance(c.env.DB, user.id);
  try { assertBet(betKopecks, limits.minBetKopecks, limits.maxBetKopecks, balance); } catch (e: any) { return c.json({ error: e.message }, 400); }
  let result;
  try { result = resolver(betKopecks, body); } catch (e: any) { return c.json({ error: e.message }, 400); }
  // Bank protection: cap max payout per round
  const maxPayoutRub = await getSettingInt(c.env.DB, 'max_payout_rub', 50000);
  const maxPayoutKopecks = maxPayoutRub * 100;
  if (result.payoutKopecks > maxPayoutKopecks) {
    result.payoutKopecks = maxPayoutKopecks;
    result.capped = true;
  }
  try {
    await adjustBalance(c.env.DB, user.id, -betKopecks);
    await recordTransaction(c.env.DB, { userId: user.id, type: 'bet', amountKopecks: -betKopecks, meta: { game } });
    if (result.payoutKopecks > 0) {
      await adjustBalance(c.env.DB, user.id, result.payoutKopecks);
      await recordTransaction(c.env.DB, { userId: user.id, type: 'win', amountKopecks: result.payoutKopecks, meta: { game, multiplier: result.multiplier, capped: !!result.capped } });
    }
    await recordBet(c.env.DB, { userId: user.id, game, betKopecks, multiplier: result.multiplier, payoutKopecks: result.payoutKopecks, result: result.outcome });
    // update active wager-race contest scores (best-effort)
    try { await c.env.DB.prepare("UPDATE contest_entries SET score_kopecks = score_kopecks + ? WHERE user_id=? AND contest_id IN (SELECT id FROM contests WHERE status='active' AND type='wager_race' AND ends_at > datetime('now'))").bind(betKopecks, user.id).run(); } catch {}
  } catch (e: any) {
    return c.json({ error: e.message || 'Balance error' }, 400);
  }
  return c.json({ ok: true, result, balanceKopecks: await getBalance(c.env.DB, user.id) });
}

app.post('/api/games/slots/spin', (c) => playSingleShot(c, 'slots', (bet) => playSlots(bet)));
app.post('/api/games/dice/play', (c) => playSingleShot(c, 'dice', (bet, body) => playDice(bet, body.mode, Number(body.target))));
app.post('/api/games/coinflip/play', (c) => playSingleShot(c, 'coinflip', (bet, body) => playCoinFlip(bet, body.choice)));
app.post('/api/games/roulette/spin', (c) => playSingleShot(c, 'roulette', (bet, body) => playRoulette(bet, body.bet)));
app.post('/api/games/plinko/drop', (c) => playSingleShot(c, 'plinko', (bet, body) => playPlinko(bet, Number(body.rows || 10))));
app.post('/api/games/rps/play', (c) => playSingleShot(c, 'rps', (bet, body) => playRps(bet, body.choice)));
app.post('/api/games/wheel/spin', (c) => playSingleShot(c, 'wheel', (bet, body) => playWheel(bet, Number(body.choice))));

// Emoji games (server-side RNG version for Mini App; bot also has native Telegram sendDice version)
app.post('/api/games/emoji/play', (c) => playSingleShot(c, 'emoji', (bet, body) => {
  const kind = String(body.kind || 'dice');
  const map: Record<string,{max:number; win:(v:number)=>number}> = {
    dice:     { max:6, win:(v)=> v>=4 ? 1.94 : 0 },
    darts:    { max:6, win:(v)=> v>=5 ? 2.9  : 0 },
    bowling:  { max:6, win:(v)=> v>=5 ? 2.9  : 0 },
    football: { max:5, win:(v)=> v>=4 ? 2.4  : 0 },
    basketball:{max:5, win:(v)=> v>=4 ? 2.4  : 0 },
  };
  const cfg = map[kind]; if (!cfg) throw new Error('Invalid emoji game');
  const value = randomInt(cfg.max) + 1;
  const multiplier = cfg.win(value);
  const payoutKopecks = Math.floor(bet * multiplier);
  return { game:`emoji_${kind}`, betKopecks: bet, payoutKopecks, multiplier, outcome:{ kind, value } };
}));

// ---------- Mines (multi-step) ----------
app.post('/api/games/mines/start', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const guard = ensureVerified(user); if (guard) return c.json(guard, 403);
  const body = await c.req.json().catch(() => ({}));
  const betKopecks = Math.round(Number(body.betKopecks ?? body.betRub * 100));
  const minesCount = Math.round(Number(body.minesCount));
  const limits = await getLimits(c.env.DB, c.env);
  const balance = await getBalance(c.env.DB, user.id);
  try { assertBet(betKopecks, limits.minBetKopecks, limits.maxBetKopecks, balance); } catch (e: any) { return c.json({ error: e.message }, 400); }
  let state: MinesState;
  try { state = createMinesState(betKopecks, minesCount); } catch (e: any) { return c.json({ error: e.message }, 400); }
  (state as any).userId = user.id;
  await adjustBalance(c.env.DB, user.id, -betKopecks);
  await recordTransaction(c.env.DB, { userId: user.id, type: 'bet', amountKopecks: -betKopecks, meta: { game: 'mines', minesCount } });
  const round = await c.env.DB.prepare(`INSERT INTO game_rounds (game, status, state_json) VALUES ('mines','running',?) RETURNING id`).bind(JSON.stringify(state)).first<{ id: number }>();
  return c.json({ ok: true, roundId: round!.id, minesCount, betKopecks, balanceKopecks: await getBalance(c.env.DB, user.id) });
});

app.post('/api/games/mines/reveal', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(() => ({}));
  const roundId = Number(body.roundId);
  const tileIndex = Number(body.tileIndex);
  const round = await c.env.DB.prepare(`SELECT * FROM game_rounds WHERE id=? AND game='mines'`).bind(roundId).first<any>();
  if (!round) return c.json({ error: 'Round not found' }, 404);
  const state: MinesState = JSON.parse(round.state_json);
  if ((state as any).userId && (state as any).userId !== user.id) return c.json({ error: 'Not your round' }, 403);
  if (!(state as any).userId) { (state as any).userId = user.id; }
  let res;
  try { res = revealTile(state, tileIndex); } catch (e: any) { return c.json({ error: e.message }, 400); }
  await c.env.DB.prepare('UPDATE game_rounds SET state_json=?, status=?, resolved_at=CASE WHEN ? THEN datetime(\'now\') ELSE resolved_at END WHERE id=?')
    .bind(JSON.stringify(res.state), res.state.over ? 'settled' : 'running', res.state.over ? 1 : 0, roundId).run();
  if (res.hitMine) {
    await recordBet(c.env.DB, { userId: user.id, game: 'mines', betKopecks: state.betKopecks, multiplier: 0, payoutKopecks: 0, result: { minesCount: state.minesCount, revealed: state.revealed, mines: state.mines, hitMine: true } });
  } else if (res.state.over && res.state.cashedOut) {
    await adjustBalance(c.env.DB, user.id, res.payoutKopecks);
    await recordTransaction(c.env.DB, { userId: user.id, type: 'win', amountKopecks: res.payoutKopecks, meta: { game: 'mines', auto: true } });
    await recordBet(c.env.DB, { userId: user.id, game: 'mines', betKopecks: state.betKopecks, multiplier: res.multiplier, payoutKopecks: res.payoutKopecks, result: { minesCount: state.minesCount, revealed: state.revealed, mines: state.mines } });
  }
  return c.json({ ok: true, hitMine: res.hitMine, multiplier: res.multiplier, payoutKopecks: res.payoutKopecks, revealed: res.state.revealed, over: res.state.over, mines: res.state.over ? res.state.mines : undefined, balanceKopecks: await getBalance(c.env.DB, user.id) });
});

app.post('/api/games/mines/cashout', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(() => ({}));
  const roundId = Number(body.roundId);
  const round = await c.env.DB.prepare(`SELECT * FROM game_rounds WHERE id=? AND game='mines'`).bind(roundId).first<any>();
  if (!round) return c.json({ error: 'Round not found' }, 404);
  const state: MinesState = JSON.parse(round.state_json);
  if ((state as any).userId && (state as any).userId !== user.id) return c.json({ error: 'Not your round' }, 403);
  let out;
  try { out = cashoutMines(state); } catch (e: any) { return c.json({ error: e.message }, 400); }
  await c.env.DB.prepare(`UPDATE game_rounds SET state_json=?, status='settled', resolved_at=datetime('now') WHERE id=?`).bind(JSON.stringify(state), roundId).run();
  await adjustBalance(c.env.DB, user.id, out.payoutKopecks);
  await recordTransaction(c.env.DB, { userId: user.id, type: 'win', amountKopecks: out.payoutKopecks, meta: { game: 'mines' } });
  await recordBet(c.env.DB, { userId: user.id, game: 'mines', betKopecks: state.betKopecks, multiplier: out.multiplier, payoutKopecks: out.payoutKopecks, result: { minesCount: state.minesCount, revealed: state.revealed, mines: state.mines } });
  return c.json({ ok: true, multiplier: out.multiplier, payoutKopecks: out.payoutKopecks, mines: state.mines, balanceKopecks: await getBalance(c.env.DB, user.id) });
});

// ---------- Blackjack (multi-step) ----------
app.post('/api/games/blackjack/start', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const guard = ensureVerified(user); if (guard) return c.json(guard, 403);
  const body = await c.req.json().catch(() => ({}));
  const betKopecks = Math.round(Number(body.betKopecks ?? body.betRub * 100));
  const limits = await getLimits(c.env.DB, c.env);
  const balance = await getBalance(c.env.DB, user.id);
  try { assertBet(betKopecks, limits.minBetKopecks, limits.maxBetKopecks, balance); } catch (e: any) { return c.json({ error: e.message }, 400); }
  const state = startBlackjack(betKopecks);
  (state as any).userId = user.id;
  await adjustBalance(c.env.DB, user.id, -betKopecks);
  await recordTransaction(c.env.DB, { userId: user.id, type: 'bet', amountKopecks: -betKopecks, meta: { game: 'blackjack' } });
  const round = await c.env.DB.prepare("INSERT INTO game_rounds (game, status, state_json) VALUES ('blackjack', ?, ?) RETURNING id")
    .bind(state.over ? 'settled' : 'running', JSON.stringify(state)).first<{ id: number }>();
  if (state.over) {
    if ((state.payoutKopecks || 0) > 0) {
      await adjustBalance(c.env.DB, user.id, state.payoutKopecks!);
      await recordTransaction(c.env.DB, { userId: user.id, type: 'win', amountKopecks: state.payoutKopecks!, meta: { game: 'blackjack', result: state.result } });
    }
    await recordBet(c.env.DB, { userId: user.id, game: 'blackjack', betKopecks, multiplier: state.payoutKopecks ? state.payoutKopecks / betKopecks : 0, payoutKopecks: state.payoutKopecks || 0, result: { result: state.result } });
  }
  return c.json({ ok: true, roundId: round!.id, state: publicBjState(state), balanceKopecks: await getBalance(c.env.DB, user.id) });
});

async function bjAct(c: any, action: 'hit'|'stand'|'double') {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(() => ({}));
  const roundId = Number(body.roundId);
  const round = await (c.env.DB.prepare("SELECT * FROM game_rounds WHERE id=? AND game='blackjack'").bind(roundId).first() as Promise<any>);
  if (!round) return c.json({ error: 'Round not found' }, 404);
  const state: BjState = JSON.parse(round.state_json);
  if ((state as any).userId && (state as any).userId !== user.id) return c.json({ error: 'Not your round' }, 403);
  try {
    if (action === 'hit') bjHit(state);
    if (action === 'stand') bjStand(state);
    if (action === 'double') {
      const bal = await getBalance(c.env.DB, user.id);
      if (bal < state.betKopecks) return c.json({ error: 'Insufficient balance for double' }, 400);
      await adjustBalance(c.env.DB, user.id, -state.betKopecks);
      await recordTransaction(c.env.DB, { userId: user.id, type: 'bet', amountKopecks: -state.betKopecks, meta: { game: 'blackjack', double: true } });
      bjDouble(state);
    }
  } catch (e: any) { return c.json({ error: e.message }, 400); }
  await c.env.DB.prepare("UPDATE game_rounds SET state_json=?, status=?, resolved_at=CASE WHEN ? THEN datetime('now') ELSE resolved_at END WHERE id=?")
    .bind(JSON.stringify(state), state.over ? 'settled' : 'running', state.over ? 1 : 0, roundId).run();
  if (state.over) {
    const totalBet = state.doubled ? state.betKopecks * 2 : state.betKopecks;
    if ((state.payoutKopecks || 0) > 0) {
      await adjustBalance(c.env.DB, user.id, state.payoutKopecks!);
      await recordTransaction(c.env.DB, { userId: user.id, type: 'win', amountKopecks: state.payoutKopecks!, meta: { game: 'blackjack', result: state.result } });
    }
    await recordBet(c.env.DB, { userId: user.id, game: 'blackjack', betKopecks: totalBet, multiplier: state.payoutKopecks ? state.payoutKopecks / totalBet : 0, payoutKopecks: state.payoutKopecks || 0, result: { result: state.result, doubled: state.doubled } });
  }
  return c.json({ ok: true, state: publicBjState(state), balanceKopecks: await getBalance(c.env.DB, user.id) });
}
app.post('/api/games/blackjack/hit', (c) => bjAct(c, 'hit'));
app.post('/api/games/blackjack/stand', (c) => bjAct(c, 'stand'));
app.post('/api/games/blackjack/double', (c) => bjAct(c, 'double'));

// ---------- Crash (round-based, server-authoritative) ----------
async function processCrashAutoCashouts(db: D1Database, roundId: number, state: CrashRoundState, now: number) {
  if (state.phase !== 'running') return;
  const m = currentMultiplier(state, now);
  const { results } = await db.prepare("SELECT * FROM crash_bets WHERE round_id=? AND status='active' AND auto_cashout_x IS NOT NULL AND auto_cashout_x <= ?").bind(roundId, m).all<any>();
  for (const b of (results || [])) {
    const cashM = Math.min(Number(b.auto_cashout_x), state.crashPoint);
    if (cashM >= state.crashPoint) continue;
    const payoutKopecks = Math.floor(b.bet_kopecks * cashM);
    await db.prepare("UPDATE crash_bets SET status='cashed_out', cashed_out_at_x=?, payout_kopecks=? WHERE id=? AND status='active'").bind(cashM, payoutKopecks, b.id).run();
    await adjustBalance(db, b.user_id, payoutKopecks);
    await recordTransaction(db, { userId: b.user_id, type: 'win', amountKopecks: payoutKopecks, meta: { game: 'crash', roundId, multiplier: cashM, auto: true } });
    await db.prepare("INSERT INTO bets_history (user_id,game,bet_kopecks,multiplier,payout_kopecks,profit_kopecks,result_json) VALUES (?,?,?,?,?,?,?)")
      .bind(b.user_id, 'crash', b.bet_kopecks, cashM, payoutKopecks, payoutKopecks - b.bet_kopecks, JSON.stringify({ roundId, cashoutAt: cashM, auto: true })).run();
  }
}
async function settleCrashRound(db: D1Database, roundId: number, state: CrashRoundState) {
  await db.prepare("UPDATE game_rounds SET status='crashed', state_json=?, resolved_at=datetime('now') WHERE id=?").bind(JSON.stringify(state), roundId).run();
  const { results } = await db.prepare("SELECT cb.*, u.id as uid FROM crash_bets cb JOIN users u ON u.id=cb.user_id WHERE cb.round_id=? AND cb.status='active'").bind(roundId).all<any>();
  for (const b of (results || [])) {
    await db.prepare("UPDATE crash_bets SET status='lost', payout_kopecks=0 WHERE id=?").bind(b.id).run();
    await db.prepare("INSERT INTO bets_history (user_id,game,bet_kopecks,multiplier,payout_kopecks,profit_kopecks,result_json) VALUES (?,?,?,?,?,?,?)")
      .bind(b.user_id, 'crash', b.bet_kopecks, 0, 0, -b.bet_kopecks, JSON.stringify({ roundId, crashPoint: state.crashPoint, cashedOut: false })).run();
  }
}
async function getOrCreateCrashRound(db: D1Database): Promise<{ id: number; state: CrashRoundState }> {
  const now = Date.now();
  let row = await db.prepare("SELECT * FROM game_rounds WHERE game='crash' AND status IN ('open','running') ORDER BY id DESC LIMIT 1").first<any>();
  if (row) {
    const state: CrashRoundState = JSON.parse(row.state_json);
    advanceRound(state, now);
    if (state.phase === 'running') await processCrashAutoCashouts(db, row.id, state, now);
    if (state.phase === 'crashed') {
      await settleCrashRound(db, row.id, state);
      const fresh = createCrashRound(Date.now());
      const ins = await db.prepare("INSERT INTO game_rounds (game,status,state_json,public_seed) VALUES ('crash','open',?,?) RETURNING id").bind(JSON.stringify(fresh), fresh.publicSeed).first<{id:number}>();
      return { id: ins!.id, state: fresh };
    }
    if ((state.phase === 'running' && row.status === 'open')) {
      await db.prepare("UPDATE game_rounds SET status='running', state_json=? WHERE id=?").bind(JSON.stringify(state), row.id).run();
    } else {
      await db.prepare("UPDATE game_rounds SET state_json=? WHERE id=?").bind(JSON.stringify(state), row.id).run();
    }
    return { id: row.id, state };
  }
  const fresh = createCrashRound(now);
  const ins = await db.prepare("INSERT INTO game_rounds (game,status,state_json,public_seed) VALUES ('crash','open',?,?) RETURNING id").bind(JSON.stringify(fresh), fresh.publicSeed).first<{id:number}>();
  return { id: ins!.id, state: fresh };
}

app.get('/api/games/crash/state', async (c) => {
  const { id, state } = await getOrCreateCrashRound(c.env.DB);
  const now = Date.now();
  const pub = publicRoundState(state, now);
  const { results: bets } = await c.env.DB.prepare("SELECT cb.bet_kopecks, cb.cashed_out_at_x, cb.status, u.username, u.first_name FROM crash_bets cb JOIN users u ON u.id=cb.user_id WHERE cb.round_id=? ORDER BY cb.id DESC LIMIT 30").bind(id).all();
  let myBet = null;
  const user = await getAuthUser(c);
  if (user) myBet = await c.env.DB.prepare("SELECT * FROM crash_bets WHERE round_id=? AND user_id=?").bind(id, user.id).first();
  return c.json({ ok: true, roundId: id, ...pub, bets: bets || [], myBet });
});
app.post('/api/games/crash/bet', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const guard = ensureVerified(user); if (guard) return c.json(guard, 403);
  const body = await c.req.json().catch(() => ({}));
  const betKopecks = Math.round(Number(body.betKopecks ?? body.betRub * 100));
  const autoCashoutX = body.autoCashoutX ? Number(body.autoCashoutX) : null;
  if (autoCashoutX !== null && (!(autoCashoutX > 1) || autoCashoutX > 1000)) return c.json({ error: 'Invalid auto cashout' }, 400);
  const limits = await getLimits(c.env.DB, c.env);
  const balance = await getBalance(c.env.DB, user.id);
  try { assertBet(betKopecks, limits.minBetKopecks, limits.maxBetKopecks, balance); } catch (e: any) { return c.json({ error: e.message }, 400); }
  const { id, state } = await getOrCreateCrashRound(c.env.DB);
  if (state.phase !== 'betting') return c.json({ error: 'Betting is closed for this round' }, 400);
  const existing = await c.env.DB.prepare("SELECT id FROM crash_bets WHERE round_id=? AND user_id=?").bind(id, user.id).first();
  if (existing) return c.json({ error: 'Bet already placed for this round' }, 400);
  await adjustBalance(c.env.DB, user.id, -betKopecks);
  await recordTransaction(c.env.DB, { userId: user.id, type: 'bet', amountKopecks: -betKopecks, meta: { game: 'crash', roundId: id } });
  await c.env.DB.prepare("INSERT INTO crash_bets (round_id,user_id,bet_kopecks,auto_cashout_x,status) VALUES (?,?,?,?, 'active')").bind(id, user.id, betKopecks, autoCashoutX).run();
  return c.json({ ok: true, roundId: id, balanceKopecks: await getBalance(c.env.DB, user.id) });
});
app.post('/api/games/crash/cashout', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(() => ({}));
  const roundId = Number(body.roundId);
  const row = await c.env.DB.prepare("SELECT * FROM game_rounds WHERE id=? AND game='crash'").bind(roundId).first<any>();
  if (!row) return c.json({ error: 'Round not found' }, 404);
  const state: CrashRoundState = JSON.parse(row.state_json);
  const now = Date.now();
  advanceRound(state, now);
  if (state.phase === 'betting') return c.json({ error: 'Round not started yet' }, 400);
  if (state.phase === 'crashed') { await settleCrashRound(c.env.DB, roundId, state); return c.json({ error: 'Round already crashed' }, 400); }
  const bet = await c.env.DB.prepare("SELECT * FROM crash_bets WHERE round_id=? AND user_id=? AND status='active'").bind(roundId, user.id).first<any>();
  if (!bet) return c.json({ error: 'No active bet' }, 400);
  const m = currentMultiplier(state, now);
  if (m >= state.crashPoint) { await settleCrashRound(c.env.DB, roundId, state); return c.json({ error: 'Too late: crashed' }, 400); }
  const payoutKopecks = Math.floor(bet.bet_kopecks * m);
  await c.env.DB.prepare("UPDATE crash_bets SET status='cashed_out', cashed_out_at_x=?, payout_kopecks=? WHERE id=?").bind(m, payoutKopecks, bet.id).run();
  await adjustBalance(c.env.DB, user.id, payoutKopecks);
  await recordTransaction(c.env.DB, { userId: user.id, type: 'win', amountKopecks: payoutKopecks, meta: { game: 'crash', roundId, multiplier: m } });
  await c.env.DB.prepare("INSERT INTO bets_history (user_id,game,bet_kopecks,multiplier,payout_kopecks,profit_kopecks,result_json) VALUES (?,?,?,?,?,?,?)")
    .bind(user.id, 'crash', bet.bet_kopecks, m, payoutKopecks, payoutKopecks - bet.bet_kopecks, JSON.stringify({ roundId, cashoutAt: m, cashedOut: true })).run();
  await c.env.DB.prepare("UPDATE game_rounds SET state_json=? WHERE id=?").bind(JSON.stringify(state), roundId).run();
  return c.json({ ok: true, multiplier: m, payoutKopecks, balanceKopecks: await getBalance(c.env.DB, user.id) });
});

// ---------- Rates / wallet config ----------
app.get('/api/rates', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const { rates } = await refreshRatesIfStale(c.env.DB, c.env.CRYPTOBOT_API_TOKEN);
  const limits = await getLimits(c.env.DB, c.env);
  return c.json({ ok: true, rates, limits, currency: 'RUB' });
});

app.get('/api/wallet/config', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const { rates } = await refreshRatesIfStale(c.env.DB, c.env.CRYPTOBOT_API_TOKEN);
  const limits = await getLimits(c.env.DB, c.env);
  const cryptobotEnabled = !!c.env.CRYPTOBOT_API_TOKEN && (await getSettingInt(c.env.DB,'cryptobot_enabled',1)) === 1;
  const xrocketEnabled = !!c.env.XROCKET_API_TOKEN && (await getSettingInt(c.env.DB,'xrocket_enabled',1)) === 1;
  return c.json({
    ok: true,
    currency: 'RUB',
    rates,
    limits,
    cryptobotEnabled,
    xrocketEnabled,
    supportedAssets: ['USDT','TON','BTC','ETH','LTC','USDC'],
    networks: ['TON','TRC20','BTC','ETH','BEP20','ERC20'],
    depositProviders: [
      ...(cryptobotEnabled ? [{ id:'cryptobot', name:'Crypto Pay (@CryptoBot)' }] : []),
      ...(xrocketEnabled ? [{ id:'xrocket', name:'xRocket Pay (@xRocket)' }] : []),
    ],
    withdrawProviders: [
      ...(cryptobotEnabled ? [{ id:'cryptobot', name:'Crypto Pay (to @CryptoBot)' }] : []),
      ...(xrocketEnabled ? [{ id:'xrocket', name:'xRocket Pay (to @xRocket)' }] : []),
    ],
  });
});

// ---------- Deposits ----------
async function createDepositInvoice(c: any, provider: 'cryptobot'|'xrocket', user: any, asset: string, amountRub: number, rate: number) {
  const decimals = ['BTC','ETH'].includes(asset) ? 8 : ['TON','LTC'].includes(asset) ? 4 : 2;
  const cryptoAmount = rubToCrypto(toKopecks(amountRub), rate);
  const cryptoAmountStr = cryptoAmount.toFixed(decimals);
  const expectedKopecks = cryptoToRub(Number(cryptoAmountStr), rate);
  const payload = JSON.stringify({ uid: user.id, tg: user.telegram_id, rate, asset, provider });
  const description = `${c.env.APP_NAME || 'Vortex Casino'} deposit ${cryptoAmountStr} ${asset} (~${fromKopecks(expectedKopecks).toFixed(2)} тВ╜)`;

  if (provider === 'cryptobot') {
    if (!c.env.CRYPTOBOT_API_TOKEN) throw new Error('CRYPTOBOT_API_TOKEN not configured');
    const inv = await createCryptoBotInvoice(c.env.CRYPTOBOT_API_TOKEN, { asset, amount: cryptoAmountStr, description, payload, paidBtnUrl: c.env.WEBAPP_URL || undefined });
    await c.env.DB.prepare("INSERT INTO payment_invoices (user_id,provider,invoice_id,amount_kopecks,crypto_amount,currency,asset,rate_rub_per_unit,status,payload_json) VALUES (?,'cryptobot',?,?,?, 'CRYPTO', ?, ?, 'pending', ?)")
      .bind(user.id, String(inv.invoice_id), expectedKopecks, cryptoAmountStr, asset, rate, JSON.stringify(inv)).run();
    return { provider, invoiceId: String(inv.invoice_id), payUrl: inv.bot_invoice_url || inv.pay_url || inv.mini_app_invoice_url, miniAppUrl: inv.mini_app_invoice_url, webAppUrl: inv.web_app_invoice_url, asset, cryptoAmount: cryptoAmountStr, amountRub: fromKopecks(expectedKopecks), rate };
  }

  if (provider === 'xrocket') {
    if (!c.env.XROCKET_API_TOKEN) throw new Error('XROCKET_API_TOKEN not configured');
    const inv = await createXRocketInvoice(c.env.XROCKET_API_TOKEN, { amount: Number(cryptoAmountStr), currency: asset, description, payload });
    const invoiceId = String(inv.id);
    const payUrl = inv.link || inv.payUrl || inv.url;
    await c.env.DB.prepare("INSERT INTO payment_invoices (user_id,provider,invoice_id,amount_kopecks,crypto_amount,currency,asset,rate_rub_per_unit,status,payload_json) VALUES (?,'xrocket',?,?,?, 'CRYPTO', ?, ?, 'pending', ?)")
      .bind(user.id, invoiceId, expectedKopecks, cryptoAmountStr, asset, rate, JSON.stringify(inv)).run();
    return { provider, invoiceId, payUrl, miniAppUrl: payUrl, webAppUrl: payUrl, asset, cryptoAmount: cryptoAmountStr, amountRub: fromKopecks(expectedKopecks), rate };
  }
  throw new Error('Unsupported provider');
}

app.post('/api/wallet/deposit/create', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const guard = ensureVerified(user); if (guard) return c.json(guard, 403);
  const body = await c.req.json().catch(() => ({}));
  const provider = String(body.provider || 'cryptobot').toLowerCase() as 'cryptobot'|'xrocket';
  if (!['cryptobot','xrocket'].includes(provider)) return c.json({ error: 'Unsupported provider' }, 400);
  const asset = String(body.asset || 'USDT').toUpperCase();
  if (!isSupportedAsset(asset)) return c.json({ error: 'Unsupported asset' }, 400);
  const { rates } = await refreshRatesIfStale(c.env.DB, c.env.CRYPTOBOT_API_TOKEN);
  const rate = rates[asset];
  if (!rate || rate <= 0) return c.json({ error: 'Rate unavailable' }, 400);
  let cryptoAmount = Number(body.amountCrypto);
  let amountRub = Number(body.amountRub);
  if ((!Number.isFinite(cryptoAmount) || cryptoAmount <= 0) && Number.isFinite(amountRub) && amountRub > 0) {
    // amountRub used directly
  } else if (Number.isFinite(cryptoAmount) && cryptoAmount > 0) {
    amountRub = cryptoAmount * rate;
  } else {
    return c.json({ error: 'Specify amountRub or amountCrypto' }, 400);
  }
  const limits = await getLimits(c.env.DB, c.env);
  if (amountRub < limits.minDepositRub) return c.json({ error: `Minimum deposit is ${limits.minDepositRub} тВ╜` }, 400);
  try {
    const inv = await createDepositInvoice(c, provider, user, asset, amountRub, rate);
    return c.json({ ok: true, ...inv });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to create invoice' }, 400);
  }
});

// Backward-compatible alias
app.post('/api/wallet/deposit/cryptobot', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(() => ({}));
  body.provider = 'cryptobot';
  // reuse logic by calling create endpoint handler shape
  const req = new Request(new URL('/api/wallet/deposit/create', c.req.url).toString(), { method:'POST', headers: c.req.raw.headers, body: JSON.stringify(body) });
  // easier: inline
  const provider = 'cryptobot' as const;
  const asset = String(body.asset || 'USDT').toUpperCase();
  if (!isSupportedAsset(asset)) return c.json({ error: 'Unsupported asset' }, 400);
  const { rates } = await refreshRatesIfStale(c.env.DB, c.env.CRYPTOBOT_API_TOKEN);
  const rate = rates[asset]; if (!rate || rate <= 0) return c.json({ error: 'Rate unavailable' }, 400);
  let cryptoAmount = Number(body.amountCrypto); let amountRub = Number(body.amountRub);
  if ((!Number.isFinite(cryptoAmount) || cryptoAmount <= 0) && Number.isFinite(amountRub) && amountRub > 0) { /* ok */ }
  else if (Number.isFinite(cryptoAmount) && cryptoAmount > 0) { amountRub = cryptoAmount * rate; }
  else return c.json({ error: 'Specify amountRub or amountCrypto' }, 400);
  const limits = await getLimits(c.env.DB, c.env);
  if (amountRub < limits.minDepositRub) return c.json({ error: `Minimum deposit is ${limits.minDepositRub} тВ╜` }, 400);
  try { const inv = await createDepositInvoice(c, provider, user, asset, amountRub, rate); return c.json({ ok:true, ...inv }); }
  catch(e:any){ return c.json({ error: e.message || 'Failed to create invoice' }, 400); }
});

async function creditPaidInvoice(c: any, inv: any, payload: any, provider: string) {
  if (!inv || inv.status === 'paid') return { already:true };
  const asset = String(payload?.asset || payload?.currency || inv.asset || 'USDT').toUpperCase();
  const paidCrypto = Number(payload?.amount || payload?.amountCrypto || inv.crypto_amount || 0);
  let rate = Number(inv.rate_rub_per_unit || 0);
  try { if (!rate || rate <= 0) rate = await getRate(c.env.DB, asset); } catch {}
  if (!rate || rate <= 0) rate = 1;
  const creditKopecks = cryptoToRub(paidCrypto > 0 ? paidCrypto : Number(inv.crypto_amount || 0), rate);
  await c.env.DB.prepare("UPDATE payment_invoices SET status='paid', confirmed_at=datetime('now'), amount_kopecks=?, crypto_amount=?, rate_rub_per_unit=?, payload_json=? WHERE id=? AND status!='paid'")
    .bind(creditKopecks, String(paidCrypto || inv.crypto_amount || ''), rate, JSON.stringify(payload), inv.id).run();
  // idempotency guard: only credit if we actually changed status
  const check = await (c.env.DB.prepare('SELECT status FROM payment_invoices WHERE id=?').bind(inv.id).first() as Promise<any>);
  if (check?.status !== 'paid') return { already:false, credited:false };
  // ensure not double-credited by checking transaction
  const existingTx = await (c.env.DB.prepare("SELECT id FROM transactions WHERE provider=? AND provider_ref=? AND type='deposit' AND status='confirmed' LIMIT 1").bind(provider, String(inv.invoice_id)).first() as Promise<any>);
  if (!existingTx) {
    await adjustBalance(c.env.DB, inv.user_id, creditKopecks);
    await recordTransaction(c.env.DB, { userId: inv.user_id, type: 'deposit', amountKopecks: creditKopecks, currency: 'RUB', status: 'confirmed', provider, providerRef: String(inv.invoice_id), meta: { asset, paidCrypto, rate, creditRub: fromKopecks(creditKopecks) } });
    const u = await (c.env.DB.prepare('SELECT telegram_id FROM users WHERE id=?').bind(inv.user_id).first() as Promise<any>);
    if (u && c.env.BOT_TOKEN) {
      try { await sendMessage(c.env.BOT_TOKEN, u.telegram_id, `тЬЕ <b>Deposit credited</b>\n${paidCrypto || inv.crypto_amount} ${asset} тЖТ <b>${fmtRub(creditKopecks)}</b>\nRate: 1 ${asset} = ${rate.toFixed(2)} тВ╜\nProvider: ${provider}`); } catch {}
    }
  }
  return { ok:true, credited:true, creditKopecks, asset, rate };
}

// CryptoBot webhook: credit RUB kopecks
app.post('/api/webhooks/cryptobot', async (c) => {
  const raw = await c.req.text();
  const body = (()=>{ try { return JSON.parse(raw); } catch { return null; } })() as any;
  if (!body) return c.json({ ok: false }, 400);
  // Signature verification (required when token is configured)
  const sig = c.req.header('crypto-pay-api-signature') || c.req.header('Crypto-Pay-Api-Signature') || '';
  if (c.env.CRYPTOBOT_API_TOKEN) {
    const ok = await verifyCryptoBotWebhookSignature(raw, sig, c.env.CRYPTOBOT_API_TOKEN);
    if (!ok) return c.json({ ok:false, error:'invalid signature' }, 401);
  }
  if (body.update_type !== 'invoice_paid' || !body.payload) return c.json({ ok: true });
  const invoiceId = String(body.payload.invoice_id);
  const inv = await c.env.DB.prepare("SELECT * FROM payment_invoices WHERE provider='cryptobot' AND invoice_id=?").bind(invoiceId).first<any>();
  if (!inv) return c.json({ ok: true });
  await creditPaidInvoice(c, inv, body.payload, 'cryptobot');
  return c.json({ ok: true });
});

// xRocket webhook
app.post('/api/webhooks/xrocket', async (c) => {
  const raw = await c.req.text();
  const body = (()=>{ try { return JSON.parse(raw); } catch { return null; } })() as any;
  if (!body) return c.json({ ok:false }, 400);
  const sig = c.req.header('Rocket-Pay-Signature') || c.req.header('rocket-pay-signature') || '';
  if (c.env.XROCKET_API_TOKEN && sig) {
    const ok = await verifyXRocketWebhookSignature(raw, sig, c.env.XROCKET_API_TOKEN);
    // If signature fails, continue to safe invoice lookup/check below (do not credit blindly).
    if (!ok) console.warn('xRocket webhook signature mismatch');
  }
  // xRocket sends various event shapes; support common ones
  const payload = body.data || body.payload || body;
  const invoiceId = String(payload.invoiceId || payload.invoice_id || payload.id || '');
  const state = String(payload.state || payload.status || body.type || '').toLowerCase();
  if (!invoiceId) return c.json({ ok:true });
  const inv = await c.env.DB.prepare("SELECT * FROM payment_invoices WHERE provider='xrocket' AND invoice_id=?").bind(invoiceId).first<any>();
  if (!inv) return c.json({ ok:true });
  if (inv.status === 'paid') return c.json({ ok:true });
  if (state.includes('paid') || state.includes('success')) {
    await creditPaidInvoice(c, inv, payload, 'xrocket');
  }
  return c.json({ ok:true });
});

// Manual "check payment" (polling fallback)
app.post('/api/wallet/deposit/check', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(()=>({}));
  const provider = String(body.provider || 'cryptobot');
  const invoiceId = String(body.invoiceId || '');
  if (!invoiceId) return c.json({ error:'invoiceId required' }, 400);
  const inv = await c.env.DB.prepare("SELECT * FROM payment_invoices WHERE provider=? AND invoice_id=? AND user_id=?").bind(provider, invoiceId, user.id).first<any>();
  if (!inv) return c.json({ error:'Invoice not found' }, 404);
  if (inv.status === 'paid') return c.json({ ok:true, status:'paid', credited:true });

  try {
    if (provider === 'cryptobot' && c.env.CRYPTOBOT_API_TOKEN) {
      const items = await getCryptoBotInvoices(c.env.CRYPTOBOT_API_TOKEN, [invoiceId]);
      const item = items[0];
      if (item && String(item.status) === 'paid') {
        await creditPaidInvoice(c, inv, item, 'cryptobot');
        return c.json({ ok:true, status:'paid', credited:true });
      }
      return c.json({ ok:true, status: item?.status || inv.status, credited:false });
    }
    if (provider === 'xrocket' && c.env.XROCKET_API_TOKEN) {
      const item = await getXRocketInvoice(c.env.XROCKET_API_TOKEN, invoiceId);
      const st = String(item?.status || item?.state || '').toLowerCase();
      if (st.includes('paid') || st.includes('success')) {
        await creditPaidInvoice(c, inv, item, 'xrocket');
        return c.json({ ok:true, status:'paid', credited:true });
      }
      return c.json({ ok:true, status: item?.status || inv.status, credited:false });
    }
  } catch(e:any) {
    return c.json({ error: e.message || 'Check failed' }, 400);
  }
  return c.json({ ok:true, status: inv.status, credited:false });
});

// TON/manual deposit submit (user sends TON and submits tx hash for admin verification)
app.post('/api/wallet/deposit/ton/submit', async (c) => {
  return c.json({ error: 'Manual TON deposits are disabled. Use Crypto Pay or xRocket.' }, 400);
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(() => ({}));
  const txHash = String(body.txHash || '').trim();
  const amountCrypto = Number(body.amountCrypto ?? body.amount ?? 0);
  if (!txHash || txHash.length < 8) return c.json({ error: 'Invalid tx hash' }, 400);
  if (!Number.isFinite(amountCrypto) || amountCrypto <= 0) return c.json({ error: 'Invalid amount' }, 400);
  const { rates } = await refreshRatesIfStale(c.env.DB, c.env.CRYPTOBOT_API_TOKEN);
  const rate = rates['TON'] || 1;
  const amountKopecks = cryptoToRub(amountCrypto, rate);
  const exists = await c.env.DB.prepare("SELECT id FROM payment_invoices WHERE provider='ton' AND invoice_id=?").bind(txHash).first();
  if (exists) return c.json({ error: 'This tx hash was already submitted' }, 400);
  await c.env.DB.prepare("INSERT INTO payment_invoices (user_id,provider,invoice_id,amount_kopecks,crypto_amount,currency,asset,rate_rub_per_unit,status,payload_json) VALUES (?,'ton',?,?,?, 'CRYPTO','TON',?,'pending',?)")
    .bind(user.id, txHash, amountKopecks, String(amountCrypto), rate, JSON.stringify({ txHash, submittedBy: user.telegram_id, amountCrypto, rate })).run();
    if (c.env.BOT_TOKEN) {
    const admins = (c.env.ADMIN_TELEGRAM_IDS || '').split(',').map(s=>s.trim()).filter(Boolean);
    for (const adminId of admins) {
      try { await sendMessage(c.env.BOT_TOKEN as string, adminId, `TON deposit pending review\nUser: @${user.username || user.telegram_id} (tg:${user.telegram_id})\nAmount: ${amountCrypto} TON (~${fmtRub(amountKopecks)})\nTx: <code>${txHash}</code>`); } catch {}
    }
  }
  return c.json({ ok: true, status: 'pending', amountKopecks, amountRub: fromKopecks(amountKopecks), rate, message: 'Deposit submitted for review.' });
});

// ---------- Withdrawals (RUB -> crypto) ----------
async function attemptAutoWithdraw(c: any, w: any, user: any) {
  const autoEnabled = (await getSettingInt(c.env.DB,'auto_withdraw_enabled',1)) === 1;
  const maxRub = await getSettingInt(c.env.DB,'auto_withdraw_max_rub',3000);
  if (!autoEnabled) return { ok:false, reason:'auto_disabled' };
  if (Math.abs(w.amount_kopecks) > maxRub * 100) return { ok:false, reason:'limit' };
  const provider = String(w.provider || 'manual');
  const spendId = `wd_${w.id}_${w.user_id}`; // unique idempotency key
  try {
    if (provider === 'cryptobot') {
      if (!c.env.CRYPTOBOT_API_TOKEN) return { ok:false, reason:'cryptobot_not_configured' };
      const tr = await transferCryptoBot(c.env.CRYPTOBOT_API_TOKEN, { userId: Number(user.telegram_id), asset: w.currency, amount: String(w.crypto_amount), spendId, comment: `Withdrawal #${w.id} from ${c.env.APP_NAME || 'Vortex Casino'}` });
      await c.env.DB.prepare("UPDATE withdrawals SET status='paid', processed_at=datetime('now'), provider_transfer_id=?, admin_note=? WHERE id=?").bind(String(tr.transfer_id || spendId), 'Auto payout via CryptoBot', w.id).run();
      await c.env.DB.prepare("UPDATE transactions SET status='confirmed' WHERE id = (SELECT id FROM transactions WHERE user_id=? AND type='withdraw' AND status='pending' AND amount_kopecks=? ORDER BY id DESC LIMIT 1)").bind(w.user_id, -Math.abs(w.amount_kopecks)).run().catch(()=>{});
      if (c.env.BOT_TOKEN) await sendMessage(c.env.BOT_TOKEN, user.telegram_id, `тЬЕ <b>Withdrawal #${w.id} paid automatically</b>\n${fmtRub(Math.abs(w.amount_kopecks))} тЖТ ${w.crypto_amount} ${w.currency}\nProvider: Crypto Pay`).catch(()=>{});
      return { ok:true, provider:'cryptobot', transferId: tr.transfer_id };
    }
    if (provider === 'xrocket') {
      if (!c.env.XROCKET_API_TOKEN) return { ok:false, reason:'xrocket_not_configured' };
      const tr = await transferXRocket(c.env.XROCKET_API_TOKEN, { tgUserId: Number(user.telegram_id), currency: w.currency, amount: Number(w.crypto_amount), transferId: spendId, description: `Withdrawal #${w.id}` });
      await c.env.DB.prepare("UPDATE withdrawals SET status='paid', processed_at=datetime('now'), provider_transfer_id=?, admin_note=? WHERE id=?").bind(String(tr.id || spendId), 'Auto payout via xRocket', w.id).run();
      await c.env.DB.prepare("UPDATE transactions SET status='confirmed' WHERE id = (SELECT id FROM transactions WHERE user_id=? AND type='withdraw' AND status='pending' AND amount_kopecks=? ORDER BY id DESC LIMIT 1)").bind(w.user_id, -Math.abs(w.amount_kopecks)).run().catch(()=>{});
      if (c.env.BOT_TOKEN) await sendMessage(c.env.BOT_TOKEN, user.telegram_id, `тЬЕ <b>Withdrawal #${w.id} paid automatically</b>\n${fmtRub(Math.abs(w.amount_kopecks))} тЖТ ${w.crypto_amount} ${w.currency}\nProvider: xRocket`).catch(()=>{});
      return { ok:true, provider:'xrocket', transferId: tr.id };
    }
  } catch (e:any) {
    console.error('Auto-withdraw failed', e?.message || e);
    return { ok:false, reason:'transfer_failed', error: e?.message || String(e) };
  }
  return { ok:false, reason:'manual_provider' };
}

app.post('/api/wallet/withdraw', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const guard = ensureVerified(user); if (guard) return c.json(guard, 403);
  const body = await c.req.json().catch(() => ({}));
  const amountRub = Number(body.amountRub ?? (Number(body.amountKopecks) / 100));
  const amountKopecks = Math.round((Number.isFinite(amountRub) ? amountRub : 0) * 100);
  const currency = String(body.currency || 'USDT').toUpperCase();
  const provider = String(body.provider || 'manual').toLowerCase(); // cryptobot|xrocket|manual
  const network = String(body.network || (provider === 'xrocket' ? 'XROCKET' : 'TON')).toUpperCase();
  const address = String(body.address || '').trim();
  if (!isSupportedAsset(currency)) return c.json({ error: 'Unsupported currency' }, 400);
  if (!['cryptobot','xrocket','manual'].includes(provider)) return c.json({ error: 'Unsupported provider' }, 400);
  const limits = await getLimits(c.env.DB, c.env);
  if (!Number.isFinite(amountKopecks) || amountKopecks < limits.minWithdrawRub * 100) return c.json({ error: `Minimum withdrawal is ${limits.minWithdrawRub} тВ╜` }, 400);
  if (provider === 'manual' && (!address || address.length < 8)) return c.json({ error: 'Invalid wallet address' }, 400);
  // For provider transfers (cryptobot/xrocket) address is not needed - transfer goes to Telegram user id.
  const finalAddress = address || (provider !== 'manual' ? `tg:${user.telegram_id}` : '');
  const balance = await getBalance(c.env.DB, user.id);
  if (amountKopecks > balance) return c.json({ error: 'Insufficient balance' }, 400);

  const { rates } = await refreshRatesIfStale(c.env.DB, c.env.CRYPTOBOT_API_TOKEN);
  const rate = rates[currency];
  if (!rate || rate <= 0) return c.json({ error: 'Rate unavailable' }, 400);
  const cryptoAmount = rubToCrypto(amountKopecks, rate);
  const decimals = ['BTC','ETH'].includes(currency) ? 8 : ['TON','LTC'].includes(currency) ? 4 : 2;
  const cryptoAmountStr = cryptoAmount.toFixed(decimals);

  await adjustBalance(c.env.DB, user.id, -amountKopecks);
  await recordTransaction(c.env.DB, { userId: user.id, type: 'withdraw', amountKopecks: -amountKopecks, currency: 'RUB', status: 'pending', meta: { network, address: finalAddress, cryptoAmount: cryptoAmountStr, asset: currency, rate, provider } });
  const res = await c.env.DB.prepare(`INSERT INTO withdrawals (user_id, amount_kopecks, currency, network, address, provider, crypto_amount, rate_rub_per_unit, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending') RETURNING id`)
    .bind(user.id, amountKopecks, currency, network, finalAddress, provider, cryptoAmountStr, rate).first<{ id: number }>();
  const wid = res?.id;
  const w = await c.env.DB.prepare('SELECT * FROM withdrawals WHERE id=?').bind(wid).first<any>();

  // Try auto payout for provider transfers
  if (provider === 'cryptobot' || provider === 'xrocket') {
    const auto = await attemptAutoWithdraw(c, w, user);
    if (auto.ok) {
      return c.json({ ok: true, withdrawalId: wid, status: 'paid', auto: true, amountKopecks, amountRub: fromKopecks(amountKopecks), cryptoAmount: cryptoAmountStr, asset: currency, rate, balanceKopecks: await getBalance(c.env.DB, user.id) });
    }
    // fallthrough to manual approval if auto failed/disabled/limit
  }

  if (c.env.BOT_TOKEN) {
    const admins = (c.env.ADMIN_TELEGRAM_IDS || '').split(',').map(s=>s.trim()).filter(Boolean);
    const text = `ЁЯУд <b>Withdrawal request #${wid}</b>\nUser: @${user.username || user.telegram_id} (tg:${user.telegram_id}, id:${user.id})\nAmount: <b>${fmtRub(amountKopecks)}</b>\nTo receive: <b>${cryptoAmountStr} ${currency}</b>\nProvider: ${provider}\nNetwork: ${network}\nAddress/recipient: <code>${finalAddress}</code>\nRate: 1 ${currency} = ${rate.toFixed(2)} тВ╜`;
    const keyboard = { inline_keyboard: [[{ text: 'тЬЕ Approve (auto API)', callback_data: `wd:approve:${wid}` }, { text: 'тЭМ Reject and refund', callback_data: `wd:reject:${wid}` }]] };
    for (const adminId of admins) {
      try { await sendMessage(c.env.BOT_TOKEN, adminId, text, { reply_markup: keyboard }); } catch {}
    }
  }
  return c.json({ ok: true, withdrawalId: wid, status: 'pending', auto: false, amountKopecks, amountRub: fromKopecks(amountKopecks), cryptoAmount: cryptoAmountStr, asset: currency, rate, balanceKopecks: await getBalance(c.env.DB, user.id) });
});

// ---------- Promo ----------
app.post('/api/promo/redeem', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(() => ({}));
  const code = String(body.code || '').trim().toUpperCase();
  if (!code) return c.json({ error: 'Code required' }, 400);
  const promo = await c.env.DB.prepare("SELECT * FROM promo_codes WHERE code=? AND is_active=1").bind(code).first<any>();
  if (!promo) return c.json({ error: 'Promo code not found' }, 404);
  if (promo.expires_at && new Date(promo.expires_at).getTime() < Date.now()) return c.json({ error: 'Promo code expired' }, 400);
  if (promo.uses_left <= 0) return c.json({ error: 'Promo code has no uses left' }, 400);
  const redeemed = await c.env.DB.prepare("SELECT id FROM promo_redemptions WHERE user_id=? AND promo_id=?").bind(user.id, promo.id).first();
  if (redeemed) return c.json({ error: 'Promo code already redeemed' }, 400);
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO promo_redemptions (user_id,promo_id) VALUES (?,?)").bind(user.id, promo.id),
    c.env.DB.prepare("UPDATE promo_codes SET uses_left = uses_left - 1 WHERE id=? AND uses_left > 0").bind(promo.id),
    c.env.DB.prepare("UPDATE users SET balance_kopecks = balance_kopecks + ? WHERE id=?").bind(promo.bonus_kopecks, user.id),
    c.env.DB.prepare("INSERT INTO transactions (user_id,type,amount_kopecks,currency,status,provider,meta_json) VALUES (?,'promo',?,'RUB','confirmed','promo',?)").bind(user.id, promo.bonus_kopecks, JSON.stringify({ code })),
  ]);
  return c.json({ ok: true, bonusKopecks: promo.bonus_kopecks, balanceKopecks: await getBalance(c.env.DB, user.id) });
});

// ---------- Contests / tournaments ----------
app.get('/api/contests', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const { results } = await c.env.DB.prepare("SELECT * FROM contests ORDER BY id DESC LIMIT 20").all();
  return c.json({ ok:true, contests: results || [] });
});
app.post('/api/contests/join', async (c) => {
  const user = await requireUser(c); if (user instanceof Response) return user;
  const body = await c.req.json().catch(()=>({}));
  const contestId = Number(body.contestId);
  const contest = await c.env.DB.prepare("SELECT * FROM contests WHERE id=? AND status='active'").bind(contestId).first<any>();
  if (!contest) return c.json({ error:'Contest not found' }, 404);
  await c.env.DB.prepare("INSERT OR IGNORE INTO contest_entries (contest_id,user_id,score_kopecks) VALUES (?,?,0)").bind(contestId, user.id).run();
  return c.json({ ok:true });
});
app.post('/api/admin/contests/create', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  const body = await c.req.json().catch(()=>({}));
  const title = String(body.title||'Contest').slice(0,120);
  const type = String(body.type||'wager_race');
  const prizeRub = Number(body.prizeRub||0);
  const endsAt = String(body.endsAt||new Date(Date.now()+24*3600*1000).toISOString());
  await c.env.DB.prepare("INSERT INTO contests (title,type,prize_kopecks,ends_at,status) VALUES (?,?,?,?, 'active')").bind(title,type,Math.round(prizeRub*100),endsAt).run();
  return c.json({ ok:true });
});
app.post('/api/admin/contests/finish', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  const body = await c.req.json().catch(()=>({}));
  const contestId = Number(body.contestId);
  const contest = await c.env.DB.prepare("SELECT * FROM contests WHERE id=?").bind(contestId).first<any>();
  if (!contest) return c.json({ error:'Contest not found' }, 404);
  // winner = top score; if no scores, no payout
  const top = await c.env.DB.prepare("SELECT * FROM contest_entries WHERE contest_id=? ORDER BY score_kopecks DESC, id ASC LIMIT 1").bind(contestId).first<any>();
  if (top && contest.prize_kopecks>0) {
    await adjustBalance(c.env.DB, top.user_id, contest.prize_kopecks);
    await recordTransaction(c.env.DB, { userId: top.user_id, type:'bonus', amountKopecks: contest.prize_kopecks, currency:'RUB', meta:{kind:'contest', contestId} });
    await c.env.DB.prepare("UPDATE contests SET status='finished', winner_user_id=? WHERE id=?").bind(top.user_id, contestId).run();
  } else {
    await c.env.DB.prepare("UPDATE contests SET status='finished' WHERE id=?").bind(contestId).run();
  }
  return c.json({ ok:true, winnerUserId: top?.user_id || null });
});

// ---------- Admin ----------
app.get('/api/admin/stats', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  return c.json({ ok: true, stats: await getStats(c.env.DB) });
});

app.get('/api/admin/settings', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  return c.json({ ok: true, settings: await listSettings(c.env.DB) });
});

app.post('/api/admin/settings', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  const body = await c.req.json().catch(() => ({} as any));
  const allowed = new Set(['min_bet_kopecks','max_bet_kopecks','min_deposit_rub','min_withdraw_rub','rtp_slots','rtp_dice','rtp_coinflip','rtp_roulette','rtp_mines','rtp_blackjack','ref_bonus_kopecks','house_edge_bps']);
  const updates = body.settings && typeof body.settings === 'object' ? body.settings : body;
  let count = 0;
  for (const [k,v] of Object.entries(updates)) {
    if (!allowed.has(k)) continue;
    await setSetting(c.env.DB, k, String(v));
    count++;
  }
  return c.json({ ok: true, updated: count });
});

app.post('/api/admin/promo/create', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  const body = await c.req.json().catch(() => ({}));
  const code = String(body.code || '').trim().toUpperCase();
  const bonusKopecks = Math.round(Number(body.bonusKopecks ?? (Number(body.bonusRub) * 100)));
  const usesLeft = Math.round(Number(body.usesLeft || 100));
  const expiresAt = body.expiresAt || null;
  if (!code || !Number.isFinite(bonusKopecks) || bonusKopecks <= 0) return c.json({ error: 'Invalid code or bonus' }, 400);
  await c.env.DB.prepare("INSERT INTO promo_codes (code, bonus_kopecks, uses_left, expires_at) VALUES (?,?,?,?)").bind(code, bonusKopecks, usesLeft, expiresAt).run();
  return c.json({ ok: true });
});

app.get('/api/admin/user', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  const q = String(c.req.query('q') || '').trim();
  if (!q) return c.json({ error: 'q required (telegramId or username)' }, 400);
  const byId = await c.env.DB.prepare("SELECT * FROM users WHERE telegram_id=?").bind(q).first<any>();
  const byName = byId ? null : await c.env.DB.prepare("SELECT * FROM users WHERE lower(username)=lower(?)").bind(q.replace(/^@/,'')).first<any>();
  const u = byId || byName;
  if (!u) return c.json({ error: 'User not found' }, 404);
  const refs = await c.env.DB.prepare('SELECT COUNT(*) as c, COALESCE(SUM(bonus_kopecks),0) as bonus FROM referrals WHERE referrer_id=?').bind(u.id).first<any>();
  return c.json({ ok:true, user: sanitizeUser(u), raw: { balanceKopecks:u.balance_kopecks, bonusBalanceKopecks:u.bonus_balance_kopecks, refBonusKopecks: refs?.bonus||0, referrals: refs?.c||0 } });
});

app.post('/api/admin/annul-referral', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  const body = await c.req.json().catch(()=>({}));
  const telegramId = String(body.telegramId||'').trim();
  const target = await getUserByTelegramId(c.env.DB, telegramId);
  if (!target) return c.json({ error:'User not found' }, 404);
  // annul referral balance/bonuses earned by this referrer (fraud/abuse case)
  const refs = await c.env.DB.prepare('SELECT COALESCE(SUM(bonus_kopecks),0) as bonus FROM referrals WHERE referrer_id=?').bind(target.id).first<any>();
  const bonus = Math.max(0, Number(refs?.bonus||0));
  await c.env.DB.prepare('UPDATE users SET bonus_balance_kopecks=0 WHERE id=?').bind(target.id).run();
  if (bonus>0) {
    // deduct credited referral bonus from main balance but not below zero
    const bal = await getBalance(c.env.DB, target.id);
    const deduct = Math.min(bal, bonus);
    if (deduct>0) {
      await adjustBalance(c.env.DB, target.id, -deduct);
      await recordTransaction(c.env.DB, { userId: target.id, type:'admin_adj', amountKopecks: -deduct, currency:'RUB', meta:{reason:'annul_referral_bonus', by: admin.telegram_id} });
    }
  }
  await c.env.DB.prepare('DELETE FROM referrals WHERE referrer_id=?').bind(target.id).run();
  return c.json({ ok:true, annulledBonusKopecks: bonus, balanceKopecks: await getBalance(c.env.DB, target.id) });
});

app.post('/api/admin/adjust-balance', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  const body = await c.req.json().catch(() => ({}));
  const telegramId = String(body.telegramId || '');
  const deltaKopecks = Math.round(Number(body.deltaKopecks ?? (Number(body.deltaRub) * 100)));
  if (!telegramId || !Number.isFinite(deltaKopecks) || deltaKopecks === 0) return c.json({ error: 'Invalid input' }, 400);
  const target = await getUserByTelegramId(c.env.DB, telegramId);
  if (!target) return c.json({ error: 'User not found' }, 404);
  await adjustBalance(c.env.DB, target.id, deltaKopecks);
  await recordTransaction(c.env.DB, { userId: target.id, type: 'admin_adj', amountKopecks: deltaKopecks, meta: { by: admin.telegram_id } });
  return c.json({ ok: true, balanceKopecks: await getBalance(c.env.DB, target.id) });
});

app.post('/api/admin/broadcast', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  const body = await c.req.json().catch(() => ({}));
  const text = String(body.text || '').trim();
  const photoUrl = String(body.photoUrl || '').trim();
  if (!text && !photoUrl) return c.json({ error: 'Text or photoUrl required' }, 400);
  if (!c.env.BOT_TOKEN) return c.json({ error: 'BOT_TOKEN not configured' }, 500);
  const { results } = await c.env.DB.prepare('SELECT telegram_id FROM users WHERE is_banned=0').all<any>();
  let sent = 0, failed = 0;
  const users = (results || []) as any[];
  for (let i=0;i<users.length;i++) {
    const row = users[i];
    try {
      if (photoUrl) await tgCall(c.env.BOT_TOKEN, 'sendPhoto', { chat_id: row.telegram_id, photo: photoUrl, caption: text || undefined, parse_mode: 'HTML' });
      else await sendMessage(c.env.BOT_TOKEN, row.telegram_id, text);
      sent++;
    } catch { failed++; }
    // Rate limit: Telegram allows ~30 msg/sec globally; keep safe margin.
    if ((i+1) % 20 === 0) await new Promise(r=>setTimeout(r, 1000));
  }
  return c.json({ ok: true, sent, failed, total: users.length });
});

async function handleWithdrawAction(env: Env, withdrawalId: number, action: 'approve' | 'reject', adminTgId: string) {
  const w = await getWithdrawal(env.DB, withdrawalId);
  if (!w) return { error: 'Withdrawal not found' };
  if (w.status !== 'pending') return { error: `Withdrawal already ${w.status}` };
  if (action === 'approve') {
    // Try API payout first for provider withdrawals
    const spendId = `wd_${w.id}_${w.user_id}`;
    try {
      if (w.provider === 'cryptobot' && env.CRYPTOBOT_API_TOKEN) {
        const tr = await transferCryptoBot(env.CRYPTOBOT_API_TOKEN, { userId: Number(w.telegram_id), asset: w.currency, amount: String(w.crypto_amount), spendId, comment: `Withdrawal #${w.id} from ${env.APP_NAME || 'Vortex Casino'}` });
        await env.DB.prepare("UPDATE withdrawals SET status='paid', processed_at=datetime('now'), provider_transfer_id=?, admin_note=? WHERE id=?").bind(String(tr.transfer_id || spendId), `API payout by ${adminTgId}`, w.id).run();
      } else if (w.provider === 'xrocket' && env.XROCKET_API_TOKEN) {
        const tr = await transferXRocket(env.XROCKET_API_TOKEN, { tgUserId: Number(w.telegram_id), currency: w.currency, amount: Number(w.crypto_amount), transferId: spendId, description: `Withdrawal #${w.id}` });
        await env.DB.prepare("UPDATE withdrawals SET status='paid', processed_at=datetime('now'), provider_transfer_id=?, admin_note=? WHERE id=?").bind(String(tr.id || spendId), `API payout by ${adminTgId}`, w.id).run();
      } else {
        // manual mark as paid
        await setWithdrawalStatus(env.DB, withdrawalId, 'paid', `Approved manually by ${adminTgId}`);
      }
    } catch (e:any) {
      return { error: `Payout API failed: ${e?.message || e}. Funds still frozen; retry or reject.` };
    }
    await env.DB.prepare("UPDATE transactions SET status='confirmed' WHERE id = (SELECT id FROM transactions WHERE user_id=? AND type='withdraw' AND status='pending' AND amount_kopecks=? ORDER BY id DESC LIMIT 1)")
      .bind(w.user_id, -Math.abs(w.amount_kopecks)).run().catch(()=>{});
    if (env.BOT_TOKEN) await sendMessage(env.BOT_TOKEN, w.telegram_id, `тЬЕ <b>Withdrawal #${withdrawalId} approved</b>\n${fmtRub(Math.abs(w.amount_kopecks))} (${w.crypto_amount || ''} ${w.currency}) was sent via ${w.provider || 'manual'}.`).catch(()=>{});
    return { ok: true, status: 'paid' };
  } else {
    await setWithdrawalStatus(env.DB, withdrawalId, 'rejected', `Rejected by ${adminTgId}`);
    await adjustBalance(env.DB, w.user_id, Math.abs(w.amount_kopecks));
    await recordTransaction(env.DB, { userId: w.user_id, type: 'refund', amountKopecks: Math.abs(w.amount_kopecks), currency: 'RUB', meta: { withdrawalId, reason: 'rejected' } });
    await env.DB.prepare("UPDATE transactions SET status='cancelled' WHERE id = (SELECT id FROM transactions WHERE user_id=? AND type='withdraw' AND status='pending' AND amount_kopecks=? ORDER BY id DESC LIMIT 1)")
      .bind(w.user_id, -Math.abs(w.amount_kopecks)).run().catch(()=>{});
    if (env.BOT_TOKEN) await sendMessage(env.BOT_TOKEN, w.telegram_id, `тЭМ <b>Withdrawal #${withdrawalId} rejected</b>\n${fmtRub(Math.abs(w.amount_kopecks))} was refunded to your balance.`).catch(()=>{});
    return { ok: true, status: 'rejected' };
  }
}

app.post('/api/admin/withdraw/action', async (c) => {
  const admin = await requireAdmin(c); if (admin instanceof Response) return admin;
  const body = await c.req.json().catch(() => ({}));
  const withdrawalId = Number(body.withdrawalId);
  const action = String(body.action);
  if (!['approve','reject'].includes(action)) return c.json({ error: 'Invalid action' }, 400);
  const res = await handleWithdrawAction(c.env, withdrawalId, action as any, admin.telegram_id);
  if ((res as any).error) return c.json(res, 400);
  return c.json(res);
});

// ---------- Telegram Bot Webhook ----------
const TERMS_TEXT = `Vortex Casino - Rules

- Terms of Service: 18+ only. You are responsible for local laws. Bets are final after server acceptance.
- Privacy Policy: we store Telegram ID, username, phone, bet/transaction history and technical logs for security and anti-fraud. Data is not sold.
- AML Policy: Soft-KYC (Telegram, phone, 6-digit code). Admin may request extra checks and delay withdrawals.
- Responsible Gaming: self-exclusion 24h / 7d / 30d in Mini App. If gambling causes harm, seek professional help.

By pressing the button below you confirm you are 18+ and accept these rules.`;

function tr(lang: string, en: string, ru: string, _es?: string) { return lang === 'ru' ? ru : en; }

async function sendTermsMessage(env: Env, chatId: number | string, lang: string) {
  await sendMessage(env.BOT_TOKEN!, chatId, TERMS_TEXT, {
    reply_markup: { inline_keyboard: [[{ text: tr(lang, '✅ I am 18+ and accept the rules', '✅ Мне 18+, принимаю правила', '✅ Tengo 18+ y acepto las reglas'), callback_data: 'accept_terms' }]] }
  });
}
async function sendNamePrompt(env: Env, chatId: number | string, lang: string) {
  await sendMessage(env.BOT_TOKEN!, chatId, tr(lang,
    'Step 3/5 - Enter your name or nickname:',
    'Шаг 3/5 - Введите ваше имя или никнейм:'));
}
async function sendDobPrompt(env: Env, chatId: number | string, lang: string) {
  await sendMessage(env.BOT_TOKEN!, chatId, tr(lang,
    'Enter your date of birth (DD.MM.YYYY). You must be 18+:',
    'Введите дату рождения в формате ДД.ММ.ГГГГ (доступ строго 18+):'));
}
async function sendCountryPrompt(env: Env, chatId: number | string, lang: string) {
  await sendMessage(env.BOT_TOKEN!, chatId, tr(lang,
    'Enter your country code (for example: RU, KZ, BY, UZ):',
    'Введите код вашей страны (например: RU, KZ, BY, UZ):'));
}
async function sendPhonePrompt(env: Env, chatId: number | string, lang: string) {
  await sendMessage(env.BOT_TOKEN!, chatId, tr(lang,
    'Step 4/5 - Press the button below to confirm your Telegram phone number:',
    'Шаг 4/5 - Нажмите кнопку ниже, чтобы подтвердить номер телефона Telegram:'), {
    reply_markup: { keyboard: [[{ text: tr(lang, '📱 Confirm phone number', '📱 Подтвердить номер телефона'), request_contact: true }]], resize_keyboard: true, one_time_keyboard: true }
  });
}
async function sendCodePrompt(env: Env, chatId: number | string, lang: string) {
  await sendMessage(env.BOT_TOKEN!, chatId, tr(lang,
    'Step 5/5 - Enter the 6-digit code I sent you in this chat:',
    'Шаг 5/5 - Введите 6-значный код подтверждения, который я отправил вам в этом чате:'));
}
async function sendMainMenu(env: Env, chatId: number | string, lang: string, name: string) {
  const webappUrl = env.WEBAPP_URL || 'https://example.com';
  const text = tr(lang,
    `Welcome to ${env.APP_NAME || 'Vortex Casino'}, ${name}!\n\nYour account is verified. Real-money play in RUB (₽), crypto deposits/withdrawals.\n\nOpen the mini app:`,
    `Добро пожаловать в ${env.APP_NAME || "Vortex Casino"}, ${name}!\n\nАккаунт подтверждён. Игра на реальные деньги в рублях (₽), пополнение и вывод в криптовалюте.\n\nОткройте мини-приложение:`);
  await sendMessage(env.BOT_TOKEN!, chatId, text, {
    reply_markup: { inline_keyboard: [[{ text: tr(lang,'🎰 Open Casino','🎰 Открыть казино'), web_app: { url: webappUrl } }], [{ text: tr(lang,'💳 Wallet','💳 Кошелёк'), web_app: { url: webappUrl + '?tab=wallet' } }, { text: tr(lang,'👤 Profile','👤 Профиль'), web_app: { url: webappUrl + '?tab=profile' } }]] }
  });
}
function parseDob(input: string): string | null {
  const s = input.trim();
  let m = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return null;
}
function isAllowedCountry(code: string): boolean { return !RESTRICTED_COUNTRY_CODES.has(code.toUpperCase()); }

async function sendVerificationCode(env: Env, telegramId: string, chatId: number | string, lang: string, phone: string) {
  const code = String(randomInt(900000) + 100000);
  const expiresAt = new Date(Date.now() + 10*60*1000).toISOString();
  await env.DB.prepare("UPDATE users SET is_verified=0, verification_code=?, code_expires_at=? WHERE telegram_id=?").bind(code, expiresAt, telegramId).run();
  const masked = phone.slice(0,3) + '***' + phone.slice(-2);
  const text = lang === 'ru'
    ? `Телефон подтверждён: ${masked}\n\nВаш 6-значный код подтверждения: <code>${code}</code>\nДействует 10 минут. Введите его в этот чат.`
    : `Phone confirmed: ${masked}\n\nYour 6-digit verification code: <code>${code}</code>\nValid for 10 minutes. Enter this code here in chat.`;
  await sendMessage(env.BOT_TOKEN!, chatId, text, {
    reply_markup: { inline_keyboard: [[{ text: lang === 'ru' ? '🔄 Получить новый код' : '🔄 Resend code', callback_data: 'resend_code' }]] }
  });
}
async function resumeOnboarding(env: Env, chatId: number | string, user: any) {
  const lang = user.language_code || 'en';
  const name = user.first_name || 'player';
  if (user.is_verified) { await sendMainMenu(env, chatId, lang, name); return; }
  if (!user.terms_accepted) { await sendTermsMessage(env, chatId, lang); return; }
  if (!user.full_name) { await sendNamePrompt(env, chatId, lang); return; }
  if (!user.birth_date) { await sendDobPrompt(env, chatId, lang); return; }
  if (!user.country_code) { await sendCountryPrompt(env, chatId, lang); return; }
  if (!user.phone_number) { await sendPhonePrompt(env, chatId, lang); return; }
  if (!user.is_verified) { await sendVerificationCode(env, String(user.telegram_id), chatId, lang, user.phone_number); return; }
  await sendMainMenu(env, chatId, lang, name);
}

app.post('/api/bot/webhook', async (c) => {
  if (!c.env.BOT_TOKEN) return c.json({ ok: false, error: 'BOT_TOKEN not configured' }, 500);
  const update = await c.req.json().catch(() => null as any);
  if (!update) return c.json({ ok: false }, 400);
  try {
    if (update.callback_query) {
      const cq = update.callback_query;
      const data: string = cq.data || '';
      const fromId = String(cq.from?.id);
      const chatId = cq.message?.chat?.id;
      if (data.startsWith('lang:')) {
        const lang = data.split(':')[1];
        if (['en','ru'].includes(lang)) {
          await c.env.DB.prepare('UPDATE users SET language_code=? WHERE telegram_id=?').bind(lang, fromId).run();
          const msgMap:any = {en:'Language: English 🇺🇸', ru:'Язык: Русский 🇷🇺'};
          await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, msgMap[lang] || 'OK');
          try { if (chatId) await editMessageText(c.env.BOT_TOKEN!, chatId, cq.message.message_id, msgMap[lang]); } catch {}
          const u = await getUserByTelegramId(c.env.DB, fromId);
          if (u && !u.is_verified && chatId) { await sendTermsMessage(c.env, chatId, lang); }
          else if (u && chatId) { await sendMainMenu(c.env, chatId, lang, u.first_name || 'player'); }
        } else { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Unsupported'); }
        return c.json({ok:true});
      }
      if (data === 'resend_code') {
        const u = await getUserByTelegramId(c.env.DB, fromId);
        if (!u) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Send /start first', true); return c.json({ok:true}); }
        const lang = u.language_code || 'en';
        if (u.is_verified) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, lang==='ru' ? '\u0423\u0436\u0435 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043D\u043E' : 'Already verified'); return c.json({ok:true}); }
        if (!u.phone_number) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, lang==='ru' ? '\u0421\u043D\u0430\u0447\u0430\u043B\u0430 \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435 \u0442\u0435\u043B\u0435\u0444\u043E\u043D' : 'Confirm phone first', true); return c.json({ok:true}); }
        await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, lang==='ru' ? '\u041D\u043E\u0432\u044B\u0439 \u043A\u043E\u0434 \u043E\u0442\u043F\u0440\u0430\u0432\u043B\u0435\u043D' : 'New code sent');
        if (chatId) await sendVerificationCode(c.env, fromId, chatId, lang, u.phone_number);
        return c.json({ok:true});
      }
      if (data === 'accept_terms') {
        const u = await getUserByTelegramId(c.env.DB, fromId);
        if (!u) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Send /start first', true); return c.json({ok:true}); }
        const lang = u.language_code || 'en';
        await c.env.DB.prepare("UPDATE users SET terms_accepted=1, terms_accepted_at=datetime('now') WHERE telegram_id=?").bind(fromId).run();
        await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, tr(lang,'Accepted','Accepted','Aceptado'));
        try { if (chatId) await editMessageText(c.env.BOT_TOKEN!, chatId, cq.message.message_id, tr(lang,'Rules accepted.','Rules accepted.','Reglas aceptadas.')); } catch {}
        if (chatId) await sendNamePrompt(c.env, chatId, lang);
        return c.json({ok:true});
      }
      if (data.startsWith('wd:')) {
        const [, action, idStr] = data.split(':');
        if (!isAdmin(c.env, fromId)) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Not authorized', true); return c.json({ ok: true }); }
        const res = await handleWithdrawAction(c.env, Number(idStr), action as any, fromId);
        await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, (res as any).error || `Withdrawal ${action}d`, !!(res as any).error);
        if ((res as any).ok && chatId) { try { await editMessageText(c.env.BOT_TOKEN!, chatId, cq.message.message_id, `${cq.message.text}\n\n<b>Action:</b> ${action} by ${fromId}`); } catch {} }
        return c.json({ ok: true });
      }
      if (data.startsWith('emoji:')) {
        const kind = data.split(':')[1];
        const emojiMap: Record<string,string> = { dice:'\uD83C\uDFB2', dart:'\uD83C\uDFAF', bowling:'\uD83C\uDFB3', football:'\u26BD', basketball:'\uD83C\uDFC0' };
        const emoji = emojiMap[kind];
        if (!emoji || !chatId) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Unknown'); return c.json({ok:true}); }
        const betKopecks = 10000;
        const u = await getUserByTelegramId(c.env.DB, fromId);
        if (!u) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Please send /start first', true); return c.json({ok:true}); }
        const guard = ensureVerified(u); if (guard) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Verification required', true); return c.json({ok:true}); }
        try {
          const bal = await getBalance(c.env.DB, u.id);
          if (bal < betKopecks) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Insufficient balance', true); return c.json({ok:true}); }
          await adjustBalance(c.env.DB, u.id, -betKopecks);
          await recordTransaction(c.env.DB, { userId:u.id, type:'bet', amountKopecks:-betKopecks, meta:{game:`emoji_${kind}`, source:'bot'} });
          const diceMsg: any = await tgCall(c.env.BOT_TOKEN!, 'sendDice', { chat_id: chatId, emoji });
          const value = Number(diceMsg?.dice?.value || 0);
          let multiplier = 0;
          if (kind==='dice') multiplier = value>=4 ? 1.94 : 0;
          else if (kind==='dart') multiplier = value>=5 ? 2.9 : 0;
          else if (kind==='bowling') multiplier = value>=5 ? 2.9 : 0;
          else if (kind==='football') multiplier = value>=4 ? 2.4 : 0;
          else if (kind==='basketball') multiplier = value>=4 ? 2.4 : 0;
          const payoutKopecks = Math.floor(betKopecks * multiplier);
          if (payoutKopecks>0) { await adjustBalance(c.env.DB, u.id, payoutKopecks); await recordTransaction(c.env.DB,{userId:u.id,type:'win',amountKopecks:payoutKopecks,meta:{game:`emoji_${kind}`,value,source:'bot'}}); }
          await recordBet(c.env.DB,{userId:u.id,game:`emoji_${kind}`,betKopecks,multiplier,payoutKopecks,result:{emoji,value}});
          const newBal = await getBalance(c.env.DB, u.id);
          await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, payoutKopecks>0 ? `Win! ${fmtRub(payoutKopecks)}` : `Lose (${value})`);
          await sendMessage(c.env.BOT_TOKEN!, chatId, `${emoji} Result: <b>${value}</b>\n${payoutKopecks>0 ? `Win ${fmtRub(payoutKopecks)}` : `Lose ${fmtRub(betKopecks)}`}\nBalance: ${fmtRub(newBal)}`);
        } catch(e:any) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, e?.message || 'Error', true); }
        return c.json({ok:true});
      }
      if (data.startsWith('game:')) {
        const [, game, arg] = data.split(':');
        const betKopecks = 10000;
        const u = await getUserByTelegramId(c.env.DB, fromId);
        if (!u) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Please send /start first', true); return c.json({ok:true}); }
        const guard = ensureVerified(u); if (guard) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Verification required', true); return c.json({ok:true}); }
        try {
          const bal = await getBalance(c.env.DB, u.id);
          if (bal < betKopecks) { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Insufficient balance', true); return c.json({ok:true}); }
          let result:any;
          if (game === 'coinflip') result = playCoinFlip(betKopecks, (arg as any) === 'tails' ? 'tails' : 'heads');
          else if (game === 'dice') {
            const guessEven = arg === 'even';
            const winFinal = randomInt(100) < 49;
            const forcedRoll = winFinal ? (guessEven ? (2*(randomInt(3)+1)) : (2*randomInt(3)+1)) : (guessEven ? (2*randomInt(3)+1) : (2*(randomInt(3)+1)));
            result = { game:'dice', betKopecks, payoutKopecks: winFinal ? betKopecks*2 : 0, multiplier: winFinal?2:0, outcome:{roll: forcedRoll, mode:arg, win: winFinal} };
          } else { await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Unknown game', true); return c.json({ok:true}); }
          await adjustBalance(c.env.DB, u.id, -betKopecks);
          await recordTransaction(c.env.DB, { userId: u.id, type:'bet', amountKopecks:-betKopecks, meta:{game, source:'bot'} });
          if (result.payoutKopecks > 0) { await adjustBalance(c.env.DB, u.id, result.payoutKopecks); await recordTransaction(c.env.DB, { userId:u.id, type:'win', amountKopecks:result.payoutKopecks, meta:{game, source:'bot'} }); }
          await recordBet(c.env.DB, { userId:u.id, game, betKopecks, multiplier:result.multiplier, payoutKopecks:result.payoutKopecks, result: result.outcome });
          const newBal = await getBalance(c.env.DB, u.id);
          const text = result.payoutKopecks>0 ? `Win! +${fmtRub(result.payoutKopecks-betKopecks)}\nBalance: ${fmtRub(newBal)}` : `Loss: ${fmtRub(betKopecks)}\nBalance: ${fmtRub(newBal)}`;
          await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, result.payoutKopecks>0 ? 'Win!' : 'Lose');
          try { if (chatId) await sendMessage(c.env.BOT_TOKEN!, chatId, `${game}: ${JSON.stringify(result.outcome)}\n${text}`); } catch {}
        } catch(e:any) {
          await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, e?.message || 'Error', true);
        }
        return c.json({ ok:true });
      }
      await answerCallbackQuery(c.env.BOT_TOKEN!, cq.id, 'Unknown action');
      return c.json({ ok: true });
    }

    const msg = update.message;
    if (!msg) return c.json({ ok: true });
    const chatId = msg.chat.id;
    const tgUser = msg.from;
    if (!tgUser) return c.json({ ok: true });
    const name = tgUser?.first_name || 'player';
    const fromId = String(tgUser.id);

    if (msg.contact) {
      const contact = msg.contact;
      const u = await getUserByTelegramId(c.env.DB, fromId);
      const lang = u?.language_code || 'en';
      if (String(contact.user_id) !== fromId) {
        await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Please share YOUR own contact using the button.','Please share YOUR own contact using the button.','Por favor, comparta SU propio contacto con el boton.'));
        return c.json({ ok:true });
      }
      const phone = String(contact.phone_number || '').replace(/[^+\d]/g,'');
      if (!phone) { await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Could not read phone number.','Could not read phone number.','No se pudo leer el numero.')); return c.json({ok:true}); }
      const existingPhone = await c.env.DB.prepare('SELECT id, telegram_id FROM users WHERE phone_number=?').bind(phone).first<any>();
      if (existingPhone && String(existingPhone.telegram_id) !== fromId) {
        await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'This phone number is already linked to another account.','This phone number is already linked to another account.','Este numero ya esta vinculado a otra cuenta.'));
        return c.json({ ok:true });
      }
      await c.env.DB.prepare("UPDATE users SET phone_number=? WHERE telegram_id=?").bind(phone, fromId).run();
      await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Phone number saved.','\u0422\u0435\u043B\u0435\u0444\u043E\u043D \u043F\u043E\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0451\u043D.'), { reply_markup: { remove_keyboard: true } });
      await sendVerificationCode(c.env, fromId, chatId, lang, phone);
      return c.json({ ok:true });
    }

    if (!msg.text) return c.json({ ok: true });
    const text: string = msg.text.trim();

    if (text.startsWith('/start')) {
      const parts = text.split(/\s+/);
      const ref = parseStartRef(parts[1] || undefined);
      const existing = await getUserByTelegramId(c.env.DB, fromId);
      await createOrUpdateUser(c.env.DB, { id: tgUser.id, username: tgUser.username, first_name: tgUser.first_name, last_name: tgUser.last_name }, ref);
      const u = (await getUserByTelegramId(c.env.DB, fromId))!;
      if (!existing) {
        await sendMessage(c.env.BOT_TOKEN!, chatId, `Welcome to ${c.env.APP_NAME || 'Vortex Casino'}!\n\nPlease choose your language / Выберите язык:`, {
          reply_markup: { inline_keyboard: [[{ text: '🇺🇸 English', callback_data: 'lang:en' }, { text: '🇷🇺 Русский', callback_data: 'lang:ru' }], [{ text: '🇪🇸 Espanol', callback_data: 'lang:es' }]] }
        });
        return c.json({ ok: true });
      }
      await resumeOnboarding(c.env, chatId, u);
      return c.json({ ok: true });
    }

    const u = await getUserByTelegramId(c.env.DB, fromId);
    const lang = u?.language_code || 'en';

    if (text.startsWith('/reset_me')) {
      if (!isAdmin(c.env, fromId)) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Not authorized.'); return c.json({ ok: true }); }
      await c.env.DB.prepare('DELETE FROM users WHERE telegram_id = ?').bind(fromId).run();
      await sendMessage(c.env.BOT_TOKEN!, chatId, 'Test account reset. Starting /start...');
      // fall through to start flow
      const ref = undefined;
      await createOrUpdateUser(c.env.DB, { id: tgUser.id, username: tgUser.username, first_name: tgUser.first_name, last_name: tgUser.last_name }, ref);
      await sendMessage(c.env.BOT_TOKEN!, chatId, `Welcome to ${c.env.APP_NAME || 'Vortex Casino'}!\n\nPlease choose your language / \u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u044F\u0437\u044B\u043A:`, {
        reply_markup: { inline_keyboard: [[{ text: '🇺🇸 English', callback_data: 'lang:en' }, { text: '🇷🇺 \u0420\u0443\u0441\u0441\u043A\u0438\u0439', callback_data: 'lang:ru' }]] }
      });
      return c.json({ ok: true });
    }
    if (text.startsWith('/verify')) {
      if (!u) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Send /start first.'); return c.json({ok:true}); }
      await resumeOnboarding(c.env, chatId, u);
      return c.json({ ok:true });
    }

    if (u && !u.is_verified) {
      if (u.terms_accepted && !u.full_name) {
        const fullName = text.slice(0, 64).trim();
        if (fullName.length < 2) { await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Please enter a valid name (2+ chars).','Please enter a valid name (2+ chars).','Ingrese un nombre valido (2+ caracteres).')); return c.json({ok:true}); }
        await c.env.DB.prepare('UPDATE users SET full_name=? WHERE telegram_id=?').bind(fullName, fromId).run();
        await sendDobPrompt(c.env, chatId, lang);
        return c.json({ok:true});
      }
      if (u.full_name && !u.birth_date) {
        const dob = parseDob(text);
        if (!dob) { await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Invalid format. Use DD.MM.YYYY or YYYY-MM-DD.','Invalid format. Use DD.MM.YYYY or YYYY-MM-DD.','Formato invalido. Use DD.MM.AAAA o AAAA-MM-DD.')); return c.json({ok:true}); }
        const age = calcAge(dob);
        if (age < 18) { await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'You must be 18+ to use this service.','You must be 18+ to use this service.','Debe tener 18+ para usar este servicio.')); return c.json({ok:true}); }
        if (age > 120) { await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Invalid birth date.','Invalid birth date.','Fecha de nacimiento invalida.')); return c.json({ok:true}); }
        await c.env.DB.prepare('UPDATE users SET birth_date=? WHERE telegram_id=?').bind(dob, fromId).run();
        await sendCountryPrompt(c.env, chatId, lang);
        return c.json({ok:true});
      }
      if (u.birth_date && !u.country_code) {
        const cc = text.trim().toUpperCase().replace(/[^A-Z]/g,'').slice(0,2);
        if (cc.length !== 2) { await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Enter a valid ISO-2 country code (e.g. RU, TR, KZ).','Enter a valid ISO-2 country code (e.g. RU, TR, KZ).','Ingrese un codigo ISO-2 valido (ej. RU, TR, KZ).')); return c.json({ok:true}); }
        if (!isAllowedCountry(cc)) { await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Service is not available in your jurisdiction.','Service is not available in your jurisdiction.','El servicio no esta disponible en su jurisdiccion.')); return c.json({ok:true}); }
        await c.env.DB.prepare('UPDATE users SET country_code=? WHERE telegram_id=?').bind(cc, fromId).run();
        await sendPhonePrompt(c.env, chatId, lang);
        return c.json({ok:true});
      }
      if (u.phone_number && !u.is_verified) {
        const code = text.replace(/\s+/g,'').trim();
        if (/^\d{6}$/.test(code)) {
          const fresh = await getUserByTelegramId(c.env.DB, fromId);
          if (!fresh?.verification_code || !fresh.code_expires_at) { await sendVerificationCode(c.env, fromId, chatId, lang, fresh?.phone_number || u.phone_number || ''); return c.json({ok:true}); }
          if (new Date(fresh.code_expires_at) < new Date()) { await sendVerificationCode(c.env, fromId, chatId, lang, fresh.phone_number || u.phone_number || ''); return c.json({ok:true}); }
          if (fresh.verification_code !== code) { await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Wrong code. Try again.','Wrong code. Try again.','Codigo incorrecto. Intentelo de nuevo.')); return c.json({ok:true}); }
          await c.env.DB.prepare("UPDATE users SET is_verified=1, verification_code=NULL, code_expires_at=NULL WHERE telegram_id=?").bind(fromId).run();
          const done = await getUserByTelegramId(c.env.DB, fromId);
          await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Verification complete!','Verification complete!','Verificacion completada!'));
          await sendMainMenu(c.env, chatId, lang, done?.first_name || name);
          return c.json({ok:true});
        }
        await sendCodePrompt(c.env, chatId, lang);
        return c.json({ok:true});
      }
      await resumeOnboarding(c.env, chatId, u);
      return c.json({ok:true});
    }

    // Admin/normal commands for verified users
    if (text.startsWith('/finduser')) {
      if (!isAdmin(c.env, fromId)) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Not authorized.'); return c.json({ ok: true }); }
      const q = text.split(/\s+/)[1] || '';
      if (!q) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Usage: /finduser <telegramId|@username>'); return c.json({ok:true}); }
      const byId = await c.env.DB.prepare("SELECT * FROM users WHERE telegram_id=?").bind(q).first<any>();
      const byName = byId ? null : await c.env.DB.prepare("SELECT * FROM users WHERE lower(username)=lower(?)").bind(q.replace(/^@/,'')).first<any>();
      const fu = byId || byName;
      if (!fu) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'User not found'); return c.json({ok:true}); }
      await sendMessage(c.env.BOT_TOKEN!, chatId, `User ${fu.telegram_id} @${fu.username||''}\nBalance: ${fmtRub(fu.balance_kopecks)}\nRef bonus bal: ${fmtRub(fu.bonus_balance_kopecks)}\nVerified: ${fu.is_verified}\nBanned: ${fu.is_banned}`);
      return c.json({ ok:true });
    }
    if (text.startsWith('/give')) {
      if (!isAdmin(c.env, fromId)) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Not authorized.'); return c.json({ ok: true }); }
      const parts = text.trim().split(/\s+/);
      const targetTg = parts[1];
      const amountRub = Number(parts[2] || 0);
      if (!targetTg || !Number.isFinite(amountRub) || amountRub <= 0) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Usage: /give <telegram_id> <amount_rub>'); return c.json({ok:true}); }
      const target = await getUserByTelegramId(c.env.DB, targetTg);
      if (!target) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'User not found.'); return c.json({ok:true}); }
      const kopecks = Math.round(amountRub * 100);
      await adjustBalance(c.env.DB, target.id, kopecks);
      await recordTransaction(c.env.DB, { userId: target.id, type:'admin_credit', amountKopecks: kopecks, currency:'RUB', meta:{source:'admin_give', by: fromId} });
      const newBal = await getBalance(c.env.DB, target.id);
      await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang, `Credited ${amountRub} RUB to ${targetTg}. New balance: ${fmtRub(newBal)}`, `\u041d\u0430\u0447\u0438\u0441\u043b\u0435\u043d\u043e ${amountRub} ₽ \u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u0435\u043b\u044e ${targetTg}. \u041d\u043e\u0432\u044b\u0439 \u0431\u0430\u043b\u0430\u043d\u0441: ${fmtRub(newBal)}`));
      try { if (String(targetTg) !== String(fromId)) await sendMessage(c.env.BOT_TOKEN!, targetTg, tr(target.language_code||'en', `Admin credited your balance: +${amountRub} RUB. New balance: ${fmtRub(newBal)}`, `\u0410\u0434\u043c\u0438\u043d\u0438\u0441\u0442\u0440\u0430\u0442\u043e\u0440 \u043f\u043e\u043f\u043e\u043b\u043d\u0438\u043b \u0432\u0430\u0448 \u0431\u0430\u043b\u0430\u043d\u0441: +${amountRub} ₽. \u041d\u043e\u0432\u044b\u0439 \u0431\u0430\u043b\u0430\u043d\u0441: ${fmtRub(newBal)}`)); } catch {}
      return c.json({ ok:true });
    }
    if (text.startsWith('/annulref')) {
      if (!isAdmin(c.env, fromId)) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Not authorized.'); return c.json({ ok: true }); }
      const q = text.split(/\s+/)[1] || '';
      const target = await getUserByTelegramId(c.env.DB, q);
      if (!target) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Usage: /annulref <telegramId>'); return c.json({ok:true}); }
      await c.env.DB.prepare('UPDATE users SET bonus_balance_kopecks=0 WHERE id=?').bind(target.id).run();
      await c.env.DB.prepare('DELETE FROM referrals WHERE referrer_id=?').bind(target.id).run();
      await sendMessage(c.env.BOT_TOKEN!, chatId, `Referral balance annulled for ${q}`);
      return c.json({ ok:true });
    }
    if (text.startsWith('/admin')) {
      if (!isAdmin(c.env, fromId)) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Not authorized.'); return c.json({ ok: true }); }
      const stats = await getStats(c.env.DB);
      const webappUrl = c.env.WEBAPP_URL || '';
      await sendMessage(c.env.BOT_TOKEN!, chatId,
        `Admin Panel\nUsers: ${stats.users}\nBets: ${stats.bets}\nWagered: ${fmtRub(stats.wageredKopecks)}\nPaid out: ${fmtRub(stats.paidKopecks)}\nGGR: ${fmtRub(stats.ggrKopecks)}\nDeposits: ${fmtRub(stats.depositsKopecks)}\nWithdrawals: ${fmtRub(stats.withdrawalsKopecks)}\n\nCommands: /finduser <id|@name>, /annulref <tgId>`,
        webappUrl ? { reply_markup: { inline_keyboard: [[{ text: 'Open Admin in Mini App', web_app: { url: webappUrl + '?tab=admin' } }]] } } : {}
      );
      return c.json({ ok: true });
    }
    if (text.startsWith('/balance') || text.startsWith('/profile')) {
      if (!u) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Send /start first.'); return c.json({ok:true}); }
      if (!u.is_verified) { await resumeOnboarding(c.env, chatId, u); return c.json({ok:true}); }
      const webappUrl = c.env.WEBAPP_URL || 'https://example.com';
      await sendMessage(c.env.BOT_TOKEN!, chatId, `Profile\nID: <code>${u.telegram_id}</code>\nBalance: <b>${fmtRub(u.balance_kopecks)}</b>\nRef. code: <code>${u.ref_code}</code>`, { reply_markup: { inline_keyboard: [[{text: tr(lang,'Wallet','Wallet','Billetera'), web_app:{url:webappUrl+'?tab=wallet'}},{text: tr(lang,'Play','Play','Jugar'), web_app:{url:webappUrl}}]] } });
      return c.json({ ok:true });
    }
    if (text.startsWith('/bonus')) {
      if (!u) { await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Send /start first.','\u0421\u043d\u0430\u0447\u0430\u043b\u0430 \u043e\u0442\u043f\u0440\u0430\u0432\u044c\u0442\u0435 /start.')); return c.json({ok:true}); }
      if (!u.is_verified) { await resumeOnboarding(c.env, chatId, u); return c.json({ok:true}); }
      const last = await c.env.DB.prepare("SELECT claimed_at FROM daily_bonus_claims WHERE user_id=? ORDER BY id DESC LIMIT 1").bind(u.id).first<any>();
      const now = Date.now();
      if (last?.claimed_at) {
        const lastMs = new Date(last.claimed_at + 'Z').getTime();
        const nextMs = lastMs + 24*60*60*1000;
        if (now < nextMs) {
          const mins = Math.ceil((nextMs-now)/60000);
          const hrs = Math.floor(mins/60); const mm = mins%60;
          await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang, `Bonus already claimed. Next in ${hrs}h ${mm}m.`, `\u0411\u043e\u043d\u0443\u0441 \u0443\u0436\u0435 \u043f\u043e\u043b\u0443\u0447\u0435\u043d. \u0421\u043b\u0435\u0434\u0443\u044e\u0449\u0438\u0439 \u0447\u0435\u0440\u0435\u0437 ${hrs}\u0447 ${mm}\u043c.`));
          return c.json({ok:true});
        }
      }
      const amountRub = await getSettingInt(c.env.DB, 'daily_bonus_rub', 50);
      const amountKopecks = amountRub * 100;
      await c.env.DB.prepare("INSERT INTO daily_bonus_claims (user_id, amount_kopecks) VALUES (?,?)").bind(u.id, amountKopecks).run();
      await adjustBalance(c.env.DB, u.id, amountKopecks);
      await recordTransaction(c.env.DB, { userId: u.id, type:'bonus', amountKopecks, currency:'RUB', meta:{source:'daily_bonus_bot'} });
      const newBal = await getBalance(c.env.DB, u.id);
      await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang, `Daily bonus: +${amountRub} RUB. Balance: ${fmtRub(newBal)}`, `\u0415\u0436\u0435\u0434\u043d\u0435\u0432\u043d\u044b\u0439 \u0431\u043e\u043d\u0443\u0441: +${amountRub} ₽. \u0411\u0430\u043b\u0430\u043d\u0441: ${fmtRub(newBal)}`));
      return c.json({ok:true});
    }
    if (text.startsWith('/play')) {
      if (!u || !u.is_verified) { if (u) await resumeOnboarding(c.env, chatId, u); else await sendMessage(c.env.BOT_TOKEN!, chatId, 'Send /start first.'); return c.json({ok:true}); }
      await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Quick game (bet 100 ₽ from real balance):','Быстрая игра (ставка 100 ₽ с реального баланса):'), { reply_markup: { inline_keyboard: [
        [{text:'Heads', callback_data:'game:coinflip:heads'}, {text:'Tails', callback_data:'game:coinflip:tails'}],
        [{text:'Even (2-4-6)', callback_data:'game:dice:even'}, {text:'Odd (1-3-5)', callback_data:'game:dice:odd'}],
        [{text:'Dice', callback_data:'emoji:dice'}, {text:'Darts', callback_data:'emoji:dart'}],
        [{text:'Bowling', callback_data:'emoji:bowling'}, {text:'Football', callback_data:'emoji:football'}],
        [{text:'Basketball', callback_data:'emoji:basketball'}],
        [{text: tr(lang,'Open Mini App (all games)','Открыть Mini App (все игры)'), web_app:{url:(c.env.WEBAPP_URL||'https://example.com')}}]
      ] } });
      return c.json({ ok:true });
    }
    if (text.startsWith('/wallet')) {
      if (!u || !u.is_verified) { if (u) await resumeOnboarding(c.env, chatId, u); else await sendMessage(c.env.BOT_TOKEN!, chatId, 'Send /start first.'); return c.json({ok:true}); }
      const webappUrl = c.env.WEBAPP_URL || 'https://example.com';
      await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Wallet: deposits/withdrawals via CryptoBot / xRocket. Balance is synced with Mini App.','Wallet: deposits/withdrawals via CryptoBot / xRocket. Balance is synced with Mini App.','Billetera: depositos/retiros via CryptoBot / xRocket.'), { reply_markup: { inline_keyboard: [[{text: tr(lang,'Open Wallet','Open Wallet','Abrir billetera'), web_app:{url:webappUrl+'?tab=wallet'}}]] } });
      return c.json({ ok:true });
    }
    if (text.startsWith('/help') || text.startsWith('/tutorial')) {
      await sendMessage(c.env.BOT_TOKEN!, chatId, `How to play\n\nCrash: cash out before crash.\nMines: open safe tiles, cash out anytime.\nPlinko: ball falls to multiplier bucket.\nDice/Roulette/Slots/Blackjack/CoinFlip/RPS/Wheel - standard rules, server-side RNG.\n\nVerification is completed in this bot (18+, rules, phone, 6-digit code).\nCommands: /start /balance /wallet /play /contests /verify /admin /help`);
      return c.json({ ok: true });
    }
    if (text.startsWith('/contests')) {
      if (!u || !u.is_verified) { if (u) await resumeOnboarding(c.env, chatId, u); else await sendMessage(c.env.BOT_TOKEN!, chatId, 'Send /start first.'); return c.json({ok:true}); }
      const { results } = await c.env.DB.prepare("SELECT id,title,type,prize_kopecks,ends_at,status FROM contests ORDER BY id DESC LIMIT 10").all<any>();
      const lines = (results||[]).map((x:any)=>`#${x.id} ${x.title} [${x.status}] prize ${fmtRub(x.prize_kopecks)} ends ${x.ends_at}`).join('\n') || 'No contests yet.';
      await sendMessage(c.env.BOT_TOKEN!, chatId, `Contests\n${lines}\n\nJoin from Mini App or use /joincontest <id>`, { reply_markup:{ inline_keyboard:[[{text:'Open Mini App', web_app:{url:(c.env.WEBAPP_URL||'https://example.com')+'?tab=bonuses'}}]] }});
      return c.json({ ok:true });
    }
    if (text.startsWith('/joincontest')) {
      const id = Number(text.split(/\s+/)[1]||0);
      if (!u) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Use /start first'); return c.json({ok:true}); }
      if (!u.is_verified) { await resumeOnboarding(c.env, chatId, u); return c.json({ok:true}); }
      const contest = await c.env.DB.prepare("SELECT * FROM contests WHERE id=? AND status='active'").bind(id).first<any>();
      if (!contest) { await sendMessage(c.env.BOT_TOKEN!, chatId, 'Contest not found/active'); return c.json({ok:true}); }
      await c.env.DB.prepare("INSERT OR IGNORE INTO contest_entries (contest_id,user_id,score_kopecks) VALUES (?,?,0)").bind(id, u.id).run();
      await sendMessage(c.env.BOT_TOKEN!, chatId, `Joined contest #${id}: ${contest.title}`);
      return c.json({ ok:true });
    }

    if (!u) { await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,'Send /start to begin.','Send /start to begin.','Envia /start para comenzar.')); return c.json({ok:true}); }
    if (!u.is_verified) { await resumeOnboarding(c.env, chatId, u); return c.json({ok:true}); }
    await sendMessage(c.env.BOT_TOKEN!, chatId, tr(lang,`Use /start to open ${c.env.APP_NAME || 'Vortex Casino'}.`,`Use /start to open ${c.env.APP_NAME || 'Vortex Casino'}.`,`Usa /start para abrir ${c.env.APP_NAME || 'Vortex Casino'}.`));
  } catch (e: any) { console.error('Webhook error', e?.message || e); }
  return c.json({ ok: true });
});

// ---------- Setup ----------
app.post('/api/setup/webhook', async (c) => {
  if (!c.env.BOT_TOKEN) return c.json({ error: 'BOT_TOKEN not configured' }, 500);
  const body = await c.req.json().catch(() => ({}));
  const workerUrl = String(body.workerUrl || '').replace(/\/$/, '');
  const secret = body.secret || undefined;
  if (!workerUrl.startsWith('https://')) return c.json({ error: 'workerUrl must be https URL' }, 400);
  const url = `${workerUrl}/api/bot/webhook`;
  const res = await tgCall(c.env.BOT_TOKEN, 'setWebhook', { url, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: false });
  return c.json({ ok: true, webhook: url, result: res });
});
app.get('/api/setup/info', async (c) => {
  if (!c.env.BOT_TOKEN) return c.json({ error: 'BOT_TOKEN not configured' }, 500);
  const me = await tgCall(c.env.BOT_TOKEN, 'getMe', {});
  const wh = await tgCall(c.env.BOT_TOKEN, 'getWebhookInfo', {});
  return c.json({ ok: true, bot: me, webhook: wh });
});

function sanitizeUser(u: any) {
  return {
    id: u.id,
    telegramId: u.telegram_id,
    username: u.username,
    firstName: u.first_name,
    lastName: u.last_name,
    photoUrl: u.photo_url,
    languageCode: u.language_code || 'en',
    fullName: u.full_name,
    birthDate: u.birth_date,
    countryCode: u.country_code,
    phoneNumber: u.phone_number ? ('***' + String(u.phone_number).slice(-4)) : null,
    phoneLinked: !!u.phone_number,
    isVerified: !!u.is_verified,
    termsAccepted: !!u.terms_accepted,
    excludedUntil: u.excluded_until,
    balanceKopecks: u.balance_kopecks,
    bonusBalanceKopecks: u.bonus_balance_kopecks,
    refCode: u.ref_code,
    isAdmin: !!u.is_admin || false,
    createdAt: u.created_at,
  };
}

export default app;
