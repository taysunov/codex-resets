#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export LC_ALL=C TZ=UTC COPYFILE_DISABLE=1
version=$(cat codex-resets/VERSION)
[[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || exit 1
grep -Fqx "## v$version" CHANGELOG.md || { echo "Добавьте описание v$version в CHANGELOG.md"; exit 1; }
dest="$PWD/output"
mkdir -p "$dest"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
base="Codex-Resets-macOS"
pack="$temp/$base"
mkdir "$pack"
# Explicitly select release files. Never copy a working tree or a Docker volume.
for file in README.md CHANGELOG.md install.command release.command; do
  test -f "$file" && test ! -L "$file" || exit 1
  cp -p "$file" "$pack/"
done
for file in VERSION SKILL.md agents/openai.yaml setup.command setup-bot.command Dockerfile compose.yaml .dockerignore \
  scripts/Info.plist scripts/Notify.swift scripts/build-mac.sh scripts/core.js scripts/desktop.js scripts/cloud.gs \
  scripts/telegram/dialog.js scripts/telegram/service.js scripts/telegram/bot.test.js \
  references/notifications.md references/telegram.md references/cloud-setup.html; do
  mkdir -p "$pack/codex-resets/$(dirname "$file")"
  src="codex-resets/$file"
  test -f "$src" && test ! -L "$src" || exit 1
  cp -p "$src" "$pack/codex-resets/$file"
done
if [ -f codex-resets/shared-bot.json ]; then
  test ! -L codex-resets/shared-bot.json || exit 1
  username=$(/usr/bin/plutil -extract username raw -o - codex-resets/shared-bot.json)
  [[ "$username" =~ ^[A-Za-z0-9_]{2,29}[Bb][Oo][Tt]$ ]] || exit 1
  printf '{"username":"%s"}\n' "$username" > "$pack/codex-resets/shared-bot.json"
fi
cat codex-resets/scripts/core.js codex-resets/scripts/cloud.gs > "$pack/CodexResetAlerts.gs"
# Use stable paths, permissions and timestamps for a reproducible macOS archive.
find "$pack" -type f -exec chmod 644 {} +
chmod 755 "$pack"/*.command "$pack"/codex-resets/*.command
find "$pack" -type f -exec /usr/bin/touch -t 200001010000 {} +
(cd "$temp" && find "$base" -type f | sort | /usr/bin/zip -qX codex-resets.zip -@)
/usr/bin/unzip -tq "$temp/codex-resets.zip"
mv "$temp/codex-resets.zip" "$dest/codex-resets.zip"
(cd "$dest" && /usr/bin/shasum -a 256 codex-resets.zip > codex-resets.zip.sha256)
printf 'Codex Reset Alerts v%s — %s/codex-resets.zip\n' "$version" "$dest"
