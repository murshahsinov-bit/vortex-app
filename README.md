# Unified Vortex Casino — Telegram Mini App + Bot

Production-ready MVP: Telegram Bot + Telegram Mini App (WebApp) casino with server-side RNG, Cloudflare Worker backend, D1 database, and static miniapp deploy.

## What’s inside

- `worker/` — Cloudflare Worker (Hono) API + Telegram bot webhook + crypto payments + admin actions
- `miniapp/` — React/Vite Telegram Mini App (Games, Wallet, Bonuses, Profile, Admin)
- `.github/workflows/` — GitHub Actions deploy for GitHub Pages (miniapp) and Cloudflare Workers (worker)
- `worker/schema.sql` — D1 schema

## Games (server-authoritative)

- Crash (rocket multiplier, cashout/auto-cashout)
- Slots (3 reels)
- Dice (over/under/exact)
- Coin Flip
- Mines (5x5, multi-step)
- Roulette (European)
- Blackjack (hit/stand/double)

## Crypto

- Deposits: CryptoBot (Crypto Pay API) invoices (USDT/TON/BTC/ETH/LTC/USDC)
- Deposits: TON manual submit (tx hash) for admin verification
- Withdrawals: user request -> funds frozen -> admin approves/rejects in Telegram inline buttons

## Quick start

See [`DEPLOY_GUIDE.md`](./DEPLOY_GUIDE.md).
