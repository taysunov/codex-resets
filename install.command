#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
fail() { echo "$*" >&2; exit 1; }
[ "$(uname -s)" = Darwin ] || fail "Эта сборка для macOS."
is_version() { [[ "$1" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]]; }
has_path() { [ -e "$1" ] || [ -L "$1" ]; }
version=$(cat codex-resets/VERSION)
is_version "$version" || fail "Неверный номер версии в архиве."
echo "Codex Reset Alerts v$version · macOS"
target="$HOME/.agents/skills/codex-resets"
other="${CODEX_HOME:-$HOME/.codex}/skills/codex-resets"
if has_path "$other"; then
  if has_path "$target" && ! [ "$target" -ef "$other" ]; then
    fail "Найдены две установки. Оставьте одну и повторите обновление. Ничего не изменено."
  fi
  target="$other"
fi
[ ! -L "$target" ] || fail "Папка скилла является ссылкой. Обновите её в исходном проекте."
[ -f codex-resets/SKILL.md ] && [ -f codex-resets/setup.command ] && [ -f codex-resets/scripts/desktop.js ] || fail "Архив неполный."
[ -z "$(find codex-resets -type l -print -quit)" ] || fail "В папке скилла найдена символическая ссылка."
echo "Путь установки — $target"
update=no
if has_path "$target"; then
  [ -f "$target/SKILL.md" ] && grep -qx 'name: codex-resets' "$target/SKILL.md" || fail "Эта папка занята. Ничего не изменено."
  [ ! "$target" -ef codex-resets ] || fail "Запустите установщик из новой распакованной папки."
  old="без номера"
  if [ -f "$target/VERSION" ]; then
    old=$(cat "$target/VERSION")
    is_version "$old" || fail "Не удалось определить установленную версию."
    if [ "$old" = "$version" ]; then
      echo 'Эта версия уже установлена. В Codex напишите $codex-resets настройки'
      exit 0
    fi
    /usr/bin/awk -v a="$old" -v b="$version" 'BEGIN {
      split(a,x,/[.]/); split(b,y,/[.]/)
      for(i=1;i<=3;i++) if (x[i]+0 != y[i]+0) exit !(x[i]+0 < y[i]+0)
      exit 1
    }' || fail "Уже установлена более новая версия v$old. Понижение отменено."
  fi
  update=yes
  echo "Установленная версия — $old. Старые файлы сохранятся в резервной копии."
  echo "Настройки Mac и данные Docker останутся на месте."
  prompt="Обновить"
else
  echo "Уведомления подключаются отдельно после установки."
  prompt="Установить"
fi
read -r -p "$prompt v$version? [да/нет] " choice || exit 0
[ "$choice" = да ] || { echo "Отменено."; exit 0; }

parent=$(dirname "$target")
mkdir -p "$parent"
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
cp -R codex-resets "$stage/new"
if [ "$update" = yes ]; then
  if [ -f "$target/shared-bot.json" ] && [ ! -L "$target/shared-bot.json" ]; then
    cp "$target/shared-bot.json" "$stage/new/shared-bot.json"
  fi
  backups="$HOME/Library/Application Support/Codex Reset Alerts/backups"
  mkdir -p "$backups"
  backup="$(mktemp -d "$backups/$(date +%Y%m%d-%H%M%S).XXXXXXXX")/codex-resets"
  mv "$target" "$backup"
  echo "Резервная копия — $backup"
fi
! has_path "$target" || fail "Путь установки занят. Установка прервана."
mv "$stage/new" "$target"
rmdir "$stage"
trap - EXIT HUP INT TERM
echo 'Готово. В Codex напишите $codex-resets настройки'
echo 'Если скилл ещё не виден, перезапустите Codex.'
if [ "$update" = yes ]; then
  echo 'Для действующего бота в Docker выберите 3, затем 5. Облачный скрипт обновляется отдельно по README.'
fi
read -r -p "Открыть выбор уведомлений сейчас? [да/нет] " answer || exit 0
if [ "$answer" = да ]; then exec /bin/bash "$target/setup.command"; fi
