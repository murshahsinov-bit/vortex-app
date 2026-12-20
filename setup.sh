#!/usr/bin/env bash
set -euo pipefail

# Unified Vortex Casino setup helper (Cloudflare + GitHub Pages)
# Run from repo root: ./setup.sh

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

echo "==> Checking prerequisites"
command -v node >/dev/null || { echo "Node.js is required"; exit 1; }
command -v npm >/dev/null || { echo "npm is required"; exit 1; }
command -v npx >/dev/null || { echo "npx is required"; exit 1; }

echo "==> Installing worker deps"
cd "$ROOT_DIR/worker"
npm install

echo "==> Installing miniapp deps"
cd "$ROOT_DIR/miniapp"
npm install

echo ""
echo "Next manual steps (secrets are NOT set by this script):"
echo "1) cd worker && npx wrangler login"
echo "2) npx wrangler d1 create tg-casino-db  (copy database_id into worker/wrangler.toml)"
echo "3) npx wrangler d1 execute tg-casino-db --file=./schema.sql --remote"
echo "4) Set secrets (wrangler secret put ...): BOT_TOKEN, BOT_USERNAME, WEBAPP_URL, ADMIN_TELEGRAM_IDS, CRYPTOBOT_API_TOKEN, JWT_SECRET"
echo "5) npx wrangler deploy"
echo "6) Set webhook: POST https://<worker-url>/api/setup/webhook {\"workerUrl\":\"https://<worker-url>\"}"
echo "7) Push to GitHub, enable Pages (Actions), set VITE_API_BASE/VITE_BASE repo variables"
echo "8) In BotFather set menu button WebApp URL to your GitHub Pages URL"
echo ""
echo "Done."
