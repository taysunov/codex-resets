#!/bin/bash
# Test only a disposable home. No launchctl changes, permissions or bot token.
set -euo pipefail
cd "$(dirname "$0")/.."
release=${1:-output}
release=$(cd "$release" && pwd)
version=$(cat codex-resets/VERSION)
(cd "$release" && /usr/bin/shasum -a 256 -c codex-resets.zip.sha256)
base=$(mktemp -d)
trap 'rm -rf "$base"' EXIT
export HOME="$base/Пробный пользователь"
export CODEX_HOME="$HOME/.codex"
mkdir -p "$HOME"
/usr/bin/unzip -q "$release/codex-resets.zip" -d "$base"
cd "$base/Codex-Resets-macOS"
run_install() { printf '%s\n' "$@" | /bin/bash install.command; }
dest="$HOME/.agents/skills/codex-resets"
other="$CODEX_HOME/skills/codex-resets"
data="$HOME/Library/Application Support/Codex Reset Alerts"
test "$(cat codex-resets/VERSION)" = "$version"
grep -Fq "/tree/v$version/codex-resets" README.md
for f in *.command codex-resets/*.command codex-resets/scripts/*.sh; do /bin/bash -n "$f"; done
node -e 'const fs=require("fs"),assert=require("node:assert/strict");const read=f=>fs.readFileSync(f,"utf8");
const app=read("CodexResetAlerts.gs"); assert.equal(app,read("codex-resets/scripts/core.js")+read("codex-resets/scripts/cloud.gs"));
assert.ok(read("codex-resets/references/cloud-setup.html").includes(JSON.stringify(app)),"stale cloud app");'
run_install нет
test ! -e "$dest"
run_install да да 0
test -x "$dest/setup.command" && test -f "$dest/SKILL.md"
test -f "$dest/references/cloud-setup.html"
test ! -e "$HOME/Library/LaunchAgents/local.codex.reset-alerts.poll.plist"
test ! -e "$data/settings.json"
test ! -e "$other"
node "$dest/scripts/desktop.js" status | grep -F "\"version\": \"$version\""
echo 'ok · установка без автозапуска'
printf 'local change\n' > "$dest/test-local"
run_install да нет
test -e "$dest/test-local"
mkdir -p "$data"
printf '{"zone":"Asia/Tokyo","lead":30}\n' > "$data/settings.json"
printf '[]\n' > "$data/seen.json"
printf '{"username":"NotificationDemoBot"}\n' > "$dest/shared-bot.json"
printf '0.0.9\n' > "$dest/VERSION"
run_install нет
test "$(cat "$dest/VERSION")" = 0.0.9
run_install да нет
test "$(cat "$dest/VERSION")" = "$version"
grep -Fqx 'local change' "$data"/backups/*/codex-resets/test-local
test ! -e "$dest/test-local"
grep -Fqx '{"zone":"Asia/Tokyo","lead":30}' "$data/settings.json"
grep -Fqx '[]' "$data/seen.json"
printf '2\nда\n' | /bin/bash "$dest/setup.command" | grep -F 'https://t.me/NotificationDemoBot?start=z_'
echo 'ok · повторная установка, отмена, обновление, настройки, бот и копия'
printf '1000.0.0\n' > "$dest/VERSION"
if run_install да нет; then exit 1; fi
test "$(cat "$dest/VERSION")" = 1000.0.0
mkdir -p "$(dirname "$other")"
mv "$dest" "$other"
mv "$other/VERSION" "$other/test-missing-version"
run_install да нет
test "$(cat "$other/VERSION")" = "$version"
test ! -e "$dest"
mkdir -p "$dest"
if run_install да нет; then exit 1; fi
echo 'ok · понижение, миграция ранней версии и конфликт двух копий'
/bin/bash release.command
cmp output/codex-resets.zip "$release/codex-resets.zip"
echo 'ok · побайтовое совпадение пересобранного ZIP'
printf '{"username":"NotificationDemoBot","token":"MUST_STAY_LOCAL"}\n' > codex-resets/shared-bot.json
for file in .env telegram.json subscribers.sqlite shared-bot.disabled; do
  printf 'MUST_STAY_LOCAL\n' > "codex-resets/$file"
done
/bin/bash release.command
test "$(unzip -p output/codex-resets.zip '*/shared-bot.json')" = '{"username":"NotificationDemoBot"}'
unzip -q output/codex-resets.zip -d "$base/rebuilt"
if grep -RF 'MUST_STAY_LOCAL' "$base/rebuilt"; then exit 1; fi
echo 'ok · служебные файлы и тестовые секреты исключены'
