#!/bin/bash
# Copyright (C) 2026 taysunov
# SPDX-License-Identifier: GPL-3.0-only
# Apply only a staged skill to an existing installation. No network or service changes.
set -euo pipefail
umask 077
fail() { echo "$*" >&2; exit 1; }
has_path() { [ -e "$1" ] || [ -L "$1" ]; }
is_version() { [[ "$1" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; }
[ "$(uname -s)" = Darwin ] || fail "Поддерживается только macOS."
case "${1:-}" in
  --check|--apply) mode=$1 ;;
  *) fail "Укажите --check для проверки или --apply для обновления." ;;
esac
source_dir=$(cd "$(dirname "$0")/.." && pwd -P)
target="$HOME/.agents/skills/codex-resets"
other="${CODEX_HOME:-$HOME/.codex}/skills/codex-resets"
if has_path "$other"; then
  if has_path "$target" && ! [ "$target" -ef "$other" ]; then
    fail "Найдены две установки. Оставьте одну и повторите обновление."
  fi
  target="$other"
fi
[ -d "$target" ] || fail 'Для первой установки используйте $skill-installer.'
[ ! -L "$target" ] || fail "Папка скилла является ссылкой. Обновите её в исходном проекте."
[ -f "$target/SKILL.md" ] && grep -qx 'name: codex-resets' "$target/SKILL.md" || fail "Путь занят другим проектом."
target=$(cd "$target" && pwd -P)
case "$source_dir/" in "$target/"*) fail "Запустите обновление из новой временной копии." ;; esac
for f in SKILL.md agents/openai.yaml LICENSE VERSION setup.command setup-bot.command scripts/desktop.js \
  scripts/core.js scripts/telegram/service.js references/cloud-setup.html Dockerfile compose.yaml; do
  [ -s "$source_dir/$f" ] || fail "Не хватает файла $f."
done
grep -qx 'name: codex-resets' "$source_dir/SKILL.md" || fail "Неверное имя скилла."
[ -z "$(find "$source_dir" -type l -print -quit)" ] || fail "В новой версии найдена символическая ссылка."
version=$(cat "$source_dir/VERSION")
is_version "$version" || fail "Неверный номер новой версии."
old="без номера"
if [ -f "$target/VERSION" ]; then
  old=$(cat "$target/VERSION")
  is_version "$old" || fail "Не удалось определить установленную версию."
  if [ "$old" = "$version" ]; then
    echo "Версия v$version уже установлена."
    exit 0
  fi
  /usr/bin/awk -v a="$old" -v b="$version" 'BEGIN {
    split(a,x,/[.]/); split(b,y,/[.]/)
    for(i=1;i<=3;i++) if (x[i]+0 != y[i]+0) exit !(x[i]+0 < y[i]+0)
    exit 1
  }' || fail "Уже установлена более новая версия v$old. Понижение отменено."
fi
echo "Codex Reset Alerts · $old → $version"
[ "$mode" = --apply ] || exit 0
parent=$(dirname "$target")
stage=$(mktemp -d "$parent/.codex-resets.XXXXXXXX")
backup=""
finish() {
  if [ -n "$backup" ] && [ -d "$backup" ] && ! has_path "$target"; then
    mv "$backup" "$target" || echo "Для восстановления используйте $backup" >&2
  fi
  rm -rf "$stage"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
cp -R "$source_dir" "$stage/new"
if [ -f "$target/shared-bot.json" ] && [ ! -L "$target/shared-bot.json" ]; then
  cp "$target/shared-bot.json" "$stage/new/shared-bot.json"
fi
backups="$HOME/Library/Application Support/Codex Reset Alerts/backups"
mkdir -p "$backups"
backup="$(mktemp -d "$backups/$(date +%Y%m%d-%H%M%S).XXXXXXXX")/codex-resets"
mv "$target" "$backup"
echo "Резервная копия — $backup"
! has_path "$target" || fail "Путь установки занят. Обновление прервано."
mv "$stage/new" "$target"
echo "Установлена версия v$version. Настройки и статус мониторинга сохранены."
