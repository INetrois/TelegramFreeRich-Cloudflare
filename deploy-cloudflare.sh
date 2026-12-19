#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export ELECTRON_SKIP_BINARY_DOWNLOAD=1
export WRANGLER_SEND_METRICS=false
npm ci --ignore-scripts --no-audit --no-fund
npm run build:web
npx --yes wrangler@4.176.0 login
npx --yes wrangler@4.176.0 deploy
echo 'Enter the Telegram bot token from BotFather in the secret prompt:'
npx --yes wrangler@4.176.0 secret put TELEGRAM_BOT_TOKEN
echo 'Generate a strong random editor access key and save it in your password manager.'
echo 'For example: openssl rand -hex 32 (run separately). Paste the key in the secret prompt:'
npx --yes wrangler@4.176.0 secret put EDITOR_ACCESS_KEY
echo 'Open the Worker URL printed above, click Settings, enter the editor access key and chat ID.'
