-- Cloudflare D1 schema for Unified TG Casino
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id TEXT NOT NULL UNIQUE,
  username TEXT,
  first_name TEXT,
  last_name TEXT,
  photo_url TEXT,
  language_code TEXT NOT NULL DEFAULT 'en',
  full_name TEXT,
  birth_date TEXT,
  country_code TEXT,
  phone_number TEXT UNIQUE,
  is_verified INTEGER NOT NULL DEFAULT 0,
  verification_code TEXT,
  code_expires_at TEXT,
  terms_accepted INTEGER NOT NULL DEFAULT 0,
  terms_accepted_at TEXT,
  excluded_until TEXT,
  client_seed TEXT,
  server_seed_hash TEXT,
  nonce INTEGER NOT NULL DEFAULT 0,
  balance_kopecks INTEGER NOT NULL DEFAULT 0,
  bonus_balance_kopecks INTEGER NOT NULL DEFAULT 0,
  ref_code TEXT NOT NULL UNIQUE,
  referred_by TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  is_banned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_users_ref_code ON users(ref_code);
CREATE INDEX IF NOT EXISTS idx_users_referred_by ON users(referred_by);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL, -- deposit|withdraw|bet|win|refund|bonus|ref_bonus|admin_adj|promo
  amount_kopecks INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'confirmed', -- pending|confirmed|failed|cancelled
  provider TEXT,
  provider_ref TEXT,
  meta_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_tx_user_id ON transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_tx_provider_ref ON transactions(provider_ref);
CREATE INDEX IF NOT EXISTS idx_tx_type_status ON transactions(type, status);

CREATE TABLE IF NOT EXISTS withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount_kopecks INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USDT',
  network TEXT NOT NULL,
  address TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending|approved|rejected|paid
  tx_hash TEXT,
  admin_note TEXT,
  admin_chat_message_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  processed_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_withdrawals_user_id ON withdrawals(user_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON withdrawals(status);

CREATE TABLE IF NOT EXISTS bets_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  game TEXT NOT NULL, -- crash|slots|dice|coinflip|mines|roulette|blackjack
  bet_kopecks INTEGER NOT NULL,
  multiplier REAL NOT NULL DEFAULT 0,
  payout_kopecks INTEGER NOT NULL DEFAULT 0,
  profit_kopecks INTEGER NOT NULL DEFAULT 0,
  result_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_bets_user_id ON bets_history(user_id);
CREATE INDEX IF NOT EXISTS idx_bets_game ON bets_history(game);
CREATE INDEX IF NOT EXISTS idx_bets_created_at ON bets_history(created_at);

CREATE TABLE IF NOT EXISTS referrals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  referrer_id INTEGER NOT NULL,
  referred_id INTEGER NOT NULL UNIQUE,
  bonus_kopecks INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (referrer_id) REFERENCES users(id),
  FOREIGN KEY (referred_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_id);

CREATE TABLE IF NOT EXISTS promo_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  bonus_kopecks INTEGER NOT NULL,
  uses_left INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS promo_redemptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  promo_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, promo_id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (promo_id) REFERENCES promo_codes(id)
);

CREATE TABLE IF NOT EXISTS game_rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', -- open|running|crashed|settled|closed
  state_json TEXT NOT NULL,
  server_seed TEXT,
  public_seed TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_game_rounds_game_status ON game_rounds(game, status);

CREATE TABLE IF NOT EXISTS crash_bets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  round_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  bet_kopecks INTEGER NOT NULL,
  auto_cashout_x REAL,
  cashed_out_at_x REAL,
  payout_kopecks INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', -- active|cashed_out|lost|refunded
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (round_id) REFERENCES game_rounds(id),
  FOREIGN KEY (user_id) REFERENCES users(id),
  UNIQUE(round_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_crash_bets_round ON crash_bets(round_id);
CREATE INDEX IF NOT EXISTS idx_crash_bets_user ON crash_bets(user_id);

CREATE TABLE IF NOT EXISTS payment_invoices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  provider TEXT NOT NULL, -- cryptobot|ton|xrocket|manual
  invoice_id TEXT,
  amount_kopecks INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'USD',
  asset TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- pending|paid|expired|failed
  payload_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  confirmed_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id),
  UNIQUE(provider, invoice_id)
);
CREATE INDEX IF NOT EXISTS idx_invoices_user ON payment_invoices(user_id);
CREATE INDEX IF NOT EXISTS idx_invoices_status ON payment_invoices(status);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT OR IGNORE INTO app_settings(key, value) VALUES
  ('house_edge_percent', '3.5'),
  ('auto_withdraw_enabled', '1'),
  ('auto_withdraw_max_rub', '3000'),
  ('max_payout_rub', '50000'),
  ('daily_bonus_rub', '50'),
  ('cryptobot_enabled', '1'),
  ('xrocket_enabled', '1');


CREATE TABLE IF NOT EXISTS daily_bonus_claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  claimed_at TEXT NOT NULL DEFAULT (datetime('now')),
  amount_kopecks INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_daily_bonus_user ON daily_bonus_claims(user_id, claimed_at DESC);


-- Contests / giveaways / tournaments
CREATE TABLE IF NOT EXISTS contests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'wager_race', -- wager_race, deposit_race, giveaway
  prize_kopecks INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT NOT NULL DEFAULT (datetime('now')),
  ends_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', -- active, finished, cancelled
  winner_user_id INTEGER REFERENCES users(id),
  meta_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_contests_status ON contests(status, ends_at DESC);

CREATE TABLE IF NOT EXISTS contest_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contest_id INTEGER NOT NULL REFERENCES contests(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  score_kopecks INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(contest_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_contest_entries_score ON contest_entries(contest_id, score_kopecks DESC);
