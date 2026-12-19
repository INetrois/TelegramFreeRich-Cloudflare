# TelegramFreeRich — Cloudflare Web порт

Вихідний проєкт: https://github.com/Aporis3674/TelegramFreeRich (MIT, Aporis3674), commit 1ce462dd4782df1226130c894f34298c45034a8e. Десктопний варіант збережено; додано вебадаптер IPC та Worker.

## Деплой з телефона в Cloudflare Dashboard

1. У https://dash.cloudflare.com/ відкрийте Workers & Pages → Create application → GitHub і виберіть цей форк.
2. Worker name: `telegram-free-rich`, production branch: `master`, root directory: `/`, build command: `npm run build:web`, deploy command: `npx --yes wrangler@4.176.0 deploy`.
3. За можливості додайте Build variable `ELECTRON_SKIP_BINARY_DOWNLOAD=1` (не секрет). Якщо автоматичне встановлення не працює, додайте Build variable `SKIP_DEPENDENCY_INSTALL=1` і замініть build command на `npm ci --ignore-scripts && npm run build:web`.
4. Натисніть Save and Deploy. Після успіху відкрийте Worker → Settings → Variables and Secrets → Add. Тип обох змінних — Secret: `TELEGRAM_BOT_TOKEN` і `EDITOR_ACCESS_KEY`. Останній має бути випадковим ключем довжиною щонайменше 32 символи. Не вказуйте ці значення в GitHub або Build variables.
5. Натисніть Deploy. Відкрийте URL `workers.dev`, у Settings введіть ключ редактора і chat ID, збережіть.

## Розгортання
Потрібні Node.js 22+ та акаунт Cloudflare. Розпакуйте архів і запустіть:
```bash
bash deploy-cloudflare.sh
```
Скрипт збере сайт, проведе OAuth-вхід у Cloudflare, розгорне Worker та попросить два секрети через інтерактивні промпти Wrangler. Вставляти токени у конфігурацію, чат чи Git не потрібно.
- TELEGRAM_BOT_TOKEN — токен від @BotFather.
- EDITOR_ACCESS_KEY — випадковий ключ не коротший за 32 символи. Наприклад, згенеруйте командою `openssl rand -hex 32` і збережіть у менеджері паролів.

Після деплою відкрийте URL Worker, перейдіть до Settings, введіть EDITOR_ACCESS_KEY і chat ID (@channel_username або числовий ID), натисніть Test connection / Save. Бот має бути адміністратором каналу з дозволом публікувати.

Ручний деплой: `npm ci --ignore-scripts && npm run build:web && npx wrangler@4.176.0 deploy`; потім встановіть обидва секрети через `npx wrangler@4.176.0 secret put НАЗВА`. Не зберігайте секрети у Git.

## Безпека
Worker обмежує API дозволеними методами та перевіряє ключ доступу. Секрет бота не повертається у браузер. Ключ редактора тримається у пам'яті, після оновлення сторінки потрібне повторне введення. Це приватний однокористувацький редактор, а не публічний SaaS. Не роздавайте ключ третім особам. Для додаткового захисту можна ввімкнути Cloudflare Access на власному домені, обмеживши доступ до свого email. Платні трансляції вимкнено.

## Перевірки
```bash
npm test
npm run test:web
npm run build:web
npx wrangler@4.176.0 deploy --dry-run
```
Оригінальні десктопні параметри проксі не застосовуються до Worker. PWA manifest додано; офлайн-публікація не підтримується. Фактичне надсилання Telegram потребує реального токена та прав; тести нового API використовують заглушку Telegram.

## Імпорт наборів емоджі
Після розблокування редактора натисніть ☺ на панелі інструментів, вставте посилання на набір (наприклад, `https://t.me/addemoji/PackName`) і натисніть Add pack. До десяти наборів зберігаються локально. Натискання на емоджі вставляє Telegram ID та його альтернативний символ. В редакторі використовується альтернативний символ, а у списку — мініатюра, якщо вона доступна. Права на створення та надсилання кастомних емоджі залежать від облікового запису бота й типу чату; перевірте реальне надсилання після деплою.
