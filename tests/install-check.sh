#!/bin/bash
# Copyright (C) 2026 taysunov
# SPDX-License-Identifier: GPL-3.0-only
# Test a skill folder alone, as produced by Codex's skill-installer.
set -euo pipefail
cd "$(dirname "$0")/.."
skill=$(cd "${1:-codex-resets}" && pwd -P)
version=$(cat codex-resets/VERSION)
cmp LICENSE "$skill/LICENSE"
grep -Fxq 'license: GPL-3.0-only' "$skill/SKILL.md"
test "$(cat "$skill/VERSION")" = "$version"
grep -Fxq '$skill-installer https://github.com/taysunov/codex-resets/tree/main/codex-resets' README.md
grep -Fxq "## v$version" CHANGELOG.md
for f in "$skill"/*.command "$skill"/scripts/*.sh; do /bin/bash -n "$f"; done
base=$(mktemp -d)
trap 'rm -rf "$base"' EXIT
export HOME="$base/Пробный пользователь"
export CODEX_HOME="$HOME/Custom Codex"
dest="$CODEX_HOME/skills/codex-resets"
other="$HOME/.agents/skills/codex-resets"
data="$HOME/Library/Application Support/Codex Reset Alerts"
mkdir -p "$(dirname "$dest")" "$base/incoming"
cp -R "$skill" "$base/incoming/codex-resets"
incoming="$base/incoming/codex-resets"
update() { /bin/bash "$incoming/scripts/apply-update.sh" "$@"; }
require_failure() {
  if "$@" >"$base/failure.log" 2>&1; then
    echo "Expected failure, got success: $*" >&2
    exit 1
  fi
}
require_failure update --apply
test ! -e "$dest"
cp -R "$skill" "$dest"
cd "$dest"
test -f SKILL.md
test -f references/update.md
test -f references/cloud-setup.html
# Python's ZIP-based install can drop the executable bit.
chmod -x ./*.command scripts/*.sh
printf '0\n' | /bin/bash setup.command | grep -F "Codex Reset Alerts v$version"
node scripts/desktop.js status | grep -F "\"version\": \"$version\""
test ! -e "$HOME/Library/LaunchAgents/local.codex.reset-alerts.poll.plist"
test ! -e "$data/settings.json"
test ! -e "$other"
node -e 'const fs=require("fs"),assert=require("node:assert/strict");const read=f=>fs.readFileSync(f,"utf8");
const app=read("scripts/core.js")+read("scripts/cloud.gs");
assert.ok(read("references/cloud-setup.html").includes(JSON.stringify(app)),"stale cloud app");'
echo 'ok · автономная папка скилла и запуск без подписки'
cd "$base"
printf 'local change\n' > "$dest/test-local"
update --apply
test -e "$dest/test-local"
require_failure /bin/bash "$dest/scripts/apply-update.sh" --apply
mkdir -p "$data"
printf '{"zone":"Asia/Tokyo","lead":30}\n' > "$data/settings.json"
printf '[]\n' > "$data/seen.json"
printf '{"username":"NotificationDemoBot"}\n' > "$dest/shared-bot.json"
printf '0.1.0\n' > "$dest/VERSION"
update --check
test "$(cat "$dest/VERSION")" = 0.1.0
test ! -e "$data/backups"
ln -s "$base" "$incoming/unexpected-link"
require_failure update --apply
mv "$incoming/unexpected-link" "$base/removed-link"
test "$(cat "$dest/VERSION")" = 0.1.0
update --apply
test "$(cat "$dest/VERSION")" = "$version"
grep -Fqx 'local change' "$data"/backups/*/codex-resets/test-local
test ! -e "$dest/test-local"
grep -Fqx '{"zone":"Asia/Tokyo","lead":30}' "$data/settings.json"
grep -Fqx '[]' "$data/seen.json"
printf '2\nда\n' | /bin/bash "$dest/setup.command" | grep -F 'https://t.me/NotificationDemoBot?start=z_'
echo 'ok · повторная установка, обновление, настройки, бот и копия'
printf '1000.0.0\n' > "$dest/VERSION"
require_failure update --apply
test "$(cat "$dest/VERSION")" = 1000.0.0
mkdir -p "$(dirname "$other")"
mv "$dest" "$other"
mv "$other/VERSION" "$other/test-missing-version"
update --apply
test "$(cat "$other/VERSION")" = "$version"
test ! -e "$dest"
mkdir -p "$dest"
require_failure update --apply
echo 'ok · понижение, миграция ранней версии и конфликт двух копий'
