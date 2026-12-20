# Unified Vortex Casino setup helper (Windows PowerShell)
# Run from repo root: .\setup.ps1

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

Write-Host "==> Checking prerequisites"
node --version | Out-Null
npm --version | Out-Null
npx --version | Out-Null

Write-Host "==> Installing worker deps"
Set-Location "$Root\worker"
npm install

Write-Host "==> Installing miniapp deps"
Set-Location "$Root\miniapp"
npm install

Write-Host ""
Write-Host "Next manual steps (secrets are NOT set by this script):"
Write-Host "1) cd worker; npx wrangler login"
Write-Host "2) npx wrangler d1 create tg-casino-db  (copy database_id into worker/wrangler.toml)"
Write-Host "3) npx wrangler d1 execute tg-casino-db --file=./schema.sql --remote"
Write-Host "4) Set secrets: npx wrangler secret put BOT_TOKEN (and BOT_USERNAME, WEBAPP_URL, ADMIN_TELEGRAM_IDS, CRYPTOBOT_API_TOKEN, JWT_SECRET)"
Write-Host "5) npx wrangler deploy"
Write-Host "6) Set webhook: POST https://<worker-url>/api/setup/webhook {\"workerUrl\":\"https://<worker-url>\"}"
Write-Host "7) Push to GitHub, enable Pages (Actions), set VITE_API_BASE/VITE_BASE repo variables"
Write-Host "8) In BotFather set menu button WebApp URL to your GitHub Pages URL"
Write-Host ""
Write-Host "Done."
