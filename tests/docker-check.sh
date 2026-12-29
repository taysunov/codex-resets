#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../codex-resets"
mock="$(cd ../tests && pwd)/mock-telegram.cjs"
project="codex-resets-e2e-$$-$RANDOM"
compose() { docker compose -p "$project" "$@"; }
cleanup() { compose down --volumes --rmi local; }
trap cleanup EXIT
compose build --quiet setup bot
trial() {
  local phase="$1" target="$2"
  shift 2
  compose run --rm -T --env "MOCK_PHASE=$phase" -v "$mock:/test.cjs:ro" --entrypoint node "$target" --require /test.cjs scripts/telegram/service.js "$@"
}
printf '999:FAKE_TEST_INPUT_NOT_A_BOT_TOKEN' | trial setup setup setup shared
trial join bot serve
trial restart bot serve
