#!/bin/sh
# Copyright (C) 2026 taysunov
# SPDX-License-Identifier: GPL-3.0-only
set -eu
cd "$(dirname "$0")"
app="${1:?Specify the notification application destination}"
mkdir -p "$app/Contents/MacOS"
cp Info.plist "$app/Contents/Info.plist"
/usr/bin/plutil -replace CFBundleShortVersionString -string "$(cat ../VERSION)" "$app/Contents/Info.plist"
cache="$(mktemp -d)"
trap 'rm -rf "$cache"' EXIT
/usr/bin/swiftc -swift-version 5 -module-cache-path "$cache" -O Notify.swift -o "$app/Contents/MacOS/ResetAlerts"
/usr/bin/codesign -f -s - "$app"
/usr/bin/codesign --verify "$app"
