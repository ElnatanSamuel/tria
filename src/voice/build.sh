#!/bin/sh
set -eu
[ "$(uname -s)" = Darwin ] || exit 0
app="dist/Tria Dictation.app"
mkdir -p "$app/Contents/MacOS"
cp src/voice/Info.plist "$app/Contents/"
cache=$(mktemp -d)
trap 'rm -rf "$cache"' EXIT
swiftc -swift-version 5 -module-cache-path "$cache" src/voice/main.swift -o "$app/Contents/MacOS/TriaVoice"
codesign --force --sign - "$app"
