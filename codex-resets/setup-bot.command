#!/bin/bash
# Copyright (C) 2026 taysunov
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail
cd "$(dirname "$0")"
if [ "$(uname -s)" != Darwin ]; then echo "Эта сборка поддерживает macOS."; exit 1; fi
if ! docker compose version >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "Установите и запустите Docker Desktop для Mac, затем повторите настройку."
  echo "https://docs.docker.com/desktop/setup/install/mac-install/"
  exit 1
fi
echo "Свой бот для уведомлений о сбросах Codex"
echo "1. Личный бот. Вход по закрытой ссылке."
echo "2. Общий бот. Любой пользователь сможет подписаться."
echo "3. Проверка лент без токена и подписки."
echo "4. Остановить контейнер с сохранением настроек."
echo "5. Запустить ранее настроенного бота."
echo "0. Выйти."
read -r -p "Выберите режим [0–5] " choice
case "$choice" in
  1) mode=private ;;
  2) mode=shared ;;
  3) docker compose run --rm --build -T check; exit ;;
  4) docker compose stop bot; exit ;;
  5) docker compose up -d --build bot; docker compose ps bot; exit ;;
  0) exit ;;
  *) echo "Отменено."; exit 1 ;;
esac
echo "Создайте отдельного бота у https://t.me/BotFather командой /newbot."
echo "Не отправляйте токен в чат. Он сохранится в томе Docker на этом Mac."
echo "Настройка заменит конфигурацию этого проекта, если она уже есть."
echo "Контейнер будет работать в фоне при запущенном Docker."
read -r -p "Настроить и запустить бота? [да/нет] " consent
[ "$consent" = "да" ] || exit
docker compose build setup bot
read -r -s -p "Токен нового бота (ввод скрыт) " secret
printf '\n'
url="$(printf '%s' "$secret" | docker compose run --rm -T setup setup "$mode")"
unset secret
docker compose up -d --force-recreate bot
if [ "$mode" = shared ]; then
  tmp="$(mktemp ./shared-bot.json.XXXXXX)"
  docker compose run --rm -T setup public > "$tmp"
  mv "$tmp" shared-bot.json
  echo "Публичная ссылка. Её можно передать пользователям."
else
  if [ -f shared-bot.json ]; then mv shared-bot.json shared-bot.disabled; fi
  echo "Закрытая ссылка. Сохраните её у себя. Она даёт право подписаться."
fi
printf '%s\n' "$url"
echo "Откройте ссылку и нажмите «Старт». Затем подтвердите время и выберите напоминание."
echo "Для проверки отправьте /status. Отмена подписки — /stop."
