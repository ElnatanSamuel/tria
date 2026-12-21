#!/bin/sh
set -eu
cd "$(dirname "$0")"
source_dir=$(pwd -P)
node -e 'if(parseInt(process.versions.node)<22){console.error("Tria needs Node.js 22 or newer");process.exit(1)}'
base="$HOME/.local/share"
dest="$base/tria-terminal"
bin="$HOME/.local/bin"
mkdir -p "$bin" "$base"
if command -v tria >/dev/null && [ "$(command -v tria)" != "$bin/tria" ]; then echo "Another tria command exists. Check PATH."; exit 1; fi
if [ -e "$bin/tria" ] || [ -L "$bin/tria" ]; then
  old=$(readlink "$bin/tria" || true)
  case "$old" in "$dest/dist/ui/tria.mjs"|"$dest/tria.mjs") ;; *) echo "Another tria executable exists. Leaving it alone."; exit 1;; esac
fi
stage=$(mktemp -d "$base/.tria-stage.XXXXXXXX")
cleanup() {
  if [ -d "$stage/previous" ]; then
    if [ -d "$dest" ]; then mv "$dest" "$stage/failed"; fi
    mv "$stage/previous" "$dest"
  fi
  rm -rf "$stage"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
mkdir "$stage/new"
cp -R package*.json setup-rtk.sh src tests "$stage/new/"
cd "$stage/new"
npm ci --no-audit --no-fund
npm run build
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
node tests/run.mjs
chmod +x dist/ui/tria.mjs
printf '%s\n' "$source_dir" > .source-dir
cd "$base"
ln -s "$dest/dist/ui/tria.mjs" "$stage/launcher"
if [ -d "$dest" ]; then mv "$dest" "$stage/previous"; fi
mv "$stage/new" "$dest"
mv -f "$stage/launcher" "$bin/tria"
trap - EXIT INT TERM HUP
rm -rf "$stage"
echo 'Installed. Run ~/.local/bin/tria in your project.'
if [ -z "${TRIA_FONTS:-}" ]; then echo 'Optional: /fonts in Tria installs the Ethiopic font and configures VS Code terminal fallbacks.'; fi
if [ "${TRIA_FONTS:-0}" = 1 ]; then
  node "$dest/src/fonts/install.mjs" || echo 'Ethiopic font setup incomplete. Tria is installed.' >&2
fi
if [ "$(uname -s)" = Darwin ] && [ "${TRIA_RTK:-0}" = 1 ]; then
 sh "$dest/setup-rtk.sh" || echo 'RTK setup incomplete. Retry with tria --rtk.'
fi
