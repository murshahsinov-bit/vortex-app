# DEPLOY_GUIDE — Unified Vortex Casino (Cloudflare + GitHub Pages)

This guide deploys the project with **no separate landing site**. Entry point is only:
- Telegram Bot (`/start` opens Mini App)
- Telegram Mini App (WebApp) hosted on GitHub Pages

## 0) What you need (free)

1. **Telegram Bot token** from [@BotFather](https://t.me/BotFather)
2. **Cloudflare account** (Workers + D1 free tier)
3. **GitHub account** (repo + GitHub Pages + Actions)
4. (Optional, for crypto deposits) **CryptoBot** token from [@CryptoBot](https://t.me/CryptoBot) / Crypto Pay API
5. Node.js 20+ and npm installed locally

## 1) Create Telegram bot

1. Open @BotFather -> `/newbot` -> get `BOT_TOKEN`.
2. Save bot username (e.g. `my_casino_bot`) — you will set it as `BOT_USERNAME`.
3. Later you will set:
   - Webhook URL: `https://<your-worker>.workers.dev/api/bot/webhook`
   - Menu button (WebApp): your GitHub Pages URL

## 2) Prepare Cloudflare Worker + D1

From `unified-tg-casino/worker`:

```bash
npm install
npx wrangler login
npx wrangler d1 create tg-casino-db
```

Copy the `database_id` from output and paste it into `worker/wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "tg-casino-db"
database_id = "<PASTE_ID_HERE>"
```

Apply schema:

```bash
npx wrangler d1 execute tg-casino-db --file=./schema.sql --remote
```

## 3) Set Worker secrets

From `worker/` (you will be prompted for values):

```bash
npx wrangler secret put BOT_TOKEN
npx wrangler secret put BOT_USERNAME
npx wrangler secret put WEBAPP_URL
npx wrangler secret put ADMIN_TELEGRAM_IDS
npx wrangler secret put CRYPTOBOT_API_TOKEN
npx wrangler secret put CRYPTOBOT_WEBHOOK_SECRET
npx wrangler secret put TON_WALLET_ADDRESS
npx wrangler secret put JWT_SECRET
```

Notes:
- `ADMIN_TELEGRAM_IDS` — comma-separated Telegram numeric IDs (your ID). Example: `123456789`.
- `WEBAPP_URL` — your GitHub Pages URL (set after Pages is live), e.g. `https://<user>.github.io/<repo>/`.
- `CRYPTOBOT_API_TOKEN` — optional but recommended for real crypto deposits.
- `CRYPTOBOT_WEBHOOK_SECRET` — optional shared secret.
- `TON_WALLET_ADDRESS` — optional static TON address for manual deposits.
- Never commit secrets. Do not create `.env` with secrets.

## 4) Deploy Worker

```bash
cd worker
npx wrangler deploy
```

You will get a URL like:
`https://tg-casino-worker.<subdomain>.workers.dev`

Check health:
`GET https://<worker-url>/`

## 5) Set Telegram webhook

Option A (curl):

```bash
curl -X POST "https://api.telegram.org/bot<BOT_TOKEN>/setWebhook" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://<worker-url>/api/bot/webhook","allowed_updates":["message","callback_query"]}'
```

Option B (Worker helper endpoint):

```bash
curl -X POST "https://<worker-url>/api/setup/webhook" \
  -H "Content-Type: application/json" \
  -d '{"workerUrl":"https://<worker-url>"}'
```

Verify:

```bash
curl "https://<worker-url>/api/setup/info"
```

## 6) Deploy Mini App to GitHub Pages

1. Push this folder to a GitHub repo (root should contain `miniapp/`, `worker/`, `.github/`).
2. In GitHub repo settings:
   - **Pages** -> Source: **GitHub Actions**
   - **Actions > Variables** add:
     - `VITE_API_BASE` = `https://<worker-url>` (no trailing slash)
     - `VITE_BASE` = `/<repo-name>/` (for project pages) or `/` (for user site)
3. Push to `main` (or run workflow manually). Workflow: `.github/workflows/deploy-miniapp.yml`.

Your miniapp URL will be:
`https://<user>.github.io/<repo>/`

## 7) Connect Mini App to BotFather

1. Update `WEBAPP_URL` secret in Cloudflare to the real GitHub Pages URL and redeploy worker.
2. In @BotFather:
   - `/setdomain` -> select bot -> enter your GitHub Pages domain
   - `/setmenubutton` -> select bot -> Web App URL = your GitHub Pages URL, title = `Play`
3. Open bot and send `/start` -> tap **Open Casino**.

## 8) Configure CryptoBot (optional but recommended)

1. Open @CryptoBot -> Crypto Pay -> create app/token.
2. Set `CRYPTOBOT_API_TOKEN` in Cloudflare secrets.
3. In Crypto Pay app settings set webhook URL to:
   `https://<worker-url>/api/webhooks/cryptobot`
4. (Optional) set `CRYPTOBOT_WEBHOOK_SECRET` and configure matching secret if used.

Deposits flow:
- Mini App creates invoice via Worker -> CryptoBot
- User pays
- CryptoBot calls webhook -> Worker credits balance idempotently

## 9) Withdrawals flow

1. User requests withdrawal in Mini App (network/address/amount).
2. Worker freezes balance and creates pending withdrawal.
3. Worker notifies admins (from `ADMIN_TELEGRAM_IDS`) in Telegram with inline buttons:
   - ✅ Confirm paid
   - ❌ Reject & refund
4. Admin action updates status and notifies user.

## 10) GitHub Actions for Worker deploy (optional)

Workflow: `.github/workflows/deploy-worker.yml`

Add GitHub repo secrets:
- `CLOUDFLARE_API_TOKEN` (Workers edit + D1 edit permissions)
- `CLOUDFLARE_ACCOUNT_ID`

Also make sure `worker/wrangler.toml` has the real `database_id`.

## 11) Local development

Worker:
```bash
cd worker
cp .dev.vars.example .dev.vars   # fill local values (do NOT commit)
npm install
npm run db:apply:local
npm run dev
```

Miniapp:
```bash
cd miniapp
cp .env.example .env
# set VITE_API_BASE=http://127.0.0.1:8787
npm install
npm run dev
```

For Telegram initData locally, use Telegram WebApp environment or test via deployed bot.

## 12) Security checklist

- [ ] Bot token and API tokens set only as Cloudflare secrets / GitHub secrets
- [ ] `ADMIN_TELEGRAM_IDS` set to your real Telegram ID(s)
- [ ] `CORS_ORIGIN` restricted to your Pages domain in production
- [ ] Webhook uses HTTPS
- [ ] D1 schema applied
- [ ] Withdrawal approvals only by admins

## Troubleshooting

- **401 Invalid initData**: open Mini App from Telegram bot button; check `BOT_TOKEN` matches the bot.
- **CryptoBot deposit not crediting**: verify webhook URL and `CRYPTOBOT_API_TOKEN`; check Worker logs (`wrangler tail`).
- **GitHub Pages blank page**: ensure `VITE_BASE` matches repo name (`/repo-name/`).
- **CORS error**: set `VITE_API_BASE` correctly and `CORS_ORIGIN` to your Pages origin.
