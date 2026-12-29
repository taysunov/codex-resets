#!/bin/bash
# Copyright (C) 2026 taysunov
# SPDX-License-Identifier: GPL-3.0-only
set -eu
cd "$(dirname "$0")"
if [ "$(uname -s)" != Darwin ]; then echo "Эта сборка поддерживает macOS."; exit 1; fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
echo "Codex Reset Alerts v$(cat VERSION) · macOS"
echo "Сейчас на Mac — $(date '+%d.%m.%Y %H:%M %Z %z')"
echo "1. Уведомления на этом Mac. Бот и Docker не нужны."
if [ -s shared-bot.json ]; then
  echo "2. Подписаться на общего бота. Свой сервер не нужен."
else
  echo "2. У меня есть ссылка на бота от владельца."
fi
echo "3. Свой Telegram-бот в Docker или проверка лент без токена."
echo "4. Telegram или Google Календарь через Google Apps Script."
echo "5. Состояние уведомлений на этом Mac."
echo "6. Остановить уведомления на этом Mac."
echo "0. Выйти."
read -r -p "Ваш выбор " choice
case "$choice" in
  0) exit ;;
  2) if [ ! -s shared-bot.json ]; then
       echo "Откройте доверенную ссылку t.me от владельца и нажмите «Старт». Выберите свой пояс и время уведомления. Токен не нужен."
       exit
     fi ;;
  3) exec /bin/bash ./setup-bot.command ;;
  4) if [ -f references/cloud-setup.html ]; then open references/cloud-setup.html; else echo "Файл references/cloud-setup.html не найден. Проверьте установку скилла."; fi; exit ;;
esac
if ! command -v node >/dev/null 2>&1; then
  if [ "$choice" = 2 ] && [ -s shared-bot.json ]; then
    name=$(/usr/bin/plutil -extract username raw -o - shared-bot.json)
    if [[ "$name" =~ ^[A-Za-z0-9_]{5,32}$ ]]; then echo "https://t.me/$name"; fi
    exit
  fi
  echo "Установите Node.js 18 или новее с https://nodejs.org/"
  exit 1
fi
case "$choice" in
  1) node scripts/desktop.js setup ;;
  2) if [ -s shared-bot.json ]; then
      read -r -p "Предложить боту часовой пояс Mac через ссылку? [да/нет] " answer
      if [ "$answer" = да ]; then node scripts/telegram/dialog.js local; else node scripts/telegram/dialog.js; fi
      echo "Откройте ссылку и нажмите «Старт». Настройки можно изменить командой /settings."
     else echo "В этой сборке нет общего бота. Выберите 1, 3 или 4."; fi ;;
  5) node scripts/desktop.js status ;;
  6) node scripts/desktop.js stop ;;
  *) echo "Отменено." ;;
esac
