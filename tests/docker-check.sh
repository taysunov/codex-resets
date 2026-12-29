#!/bin/bash
# Copyright (C) 2026 taysunov
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail
cd "$(dirname "$0")/../codex-resets"
mock="$(cd ../tests && pwd)/mock-telegram.cjs"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Reproduce a skill update on a Mac with a private umask.
(umask 077; cp -R compose.yaml .dockerignore Dockerfile LICENSE VERSION scripts "$tmp/")
cd "$tmp"
project="codex-resets-e2e-$$-$RANDOM"
compose() { docker compose -p "$project" "$@"; }
cleanup() { compose --profile tools down --volumes --rmi local; rm -rf "$tmp"; }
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
