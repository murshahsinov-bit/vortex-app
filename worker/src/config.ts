export interface Env {
  DB: D1Database;
  APP_NAME: string;
  CORS_ORIGIN: string;
  MIN_BET_KOPECKS: string;
  MAX_BET_KOPECKS: string;
  HOUSE_EDGE_BPS: string;
  BOT_TOKEN?: string;
  BOT_USERNAME?: string;
  WEBAPP_URL?: string;
  ADMIN_TELEGRAM_IDS?: string;
  CRYPTOBOT_API_TOKEN?: string;
  CRYPTOBOT_WEBHOOK_SECRET?: string;
  TON_WALLET_ADDRESS?: string;
  TON_API_KEY?: string;
  XROCKET_API_TOKEN?: string;
  JWT_SECRET?: string;
}

export function getConfig(env: Env) {
  const adminIds = (env.ADMIN_TELEGRAM_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    appName: env.APP_NAME || 'Vortex Casino',
    corsOrigin: env.CORS_ORIGIN || '*',
    // Fallbacks only; real limits are read from D1 app_settings when available.
    minBetKopecks: parseInt(env.MIN_BET_KOPECKS || '1000', 10),   // 10 RUB
    maxBetKopecks: parseInt(env.MAX_BET_KOPECKS || '5000000', 10), // 50 000 RUB
    houseEdgeBps: parseInt(env.HOUSE_EDGE_BPS || '300', 10),
    adminIds,
  };
}

export function isAdmin(env: Env, telegramId: string | number): boolean {
  const { adminIds } = getConfig(env);
  return adminIds.includes(String(telegramId));
}
