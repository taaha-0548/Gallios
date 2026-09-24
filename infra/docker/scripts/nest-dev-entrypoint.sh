#!/bin/sh
set -e

# WATCH_PACKAGES: space-separated package folder names under packages/ and libs/
# APP_WORKDIR: path to Nest app (e.g. apps/platform-core)
# APP_NAME: provider app folder name (e.g. bank-service) — also watches libs/provider-common

watch_pkg() {
  dir="$1"
  if [ -f "$dir/tsconfig.json" ]; then
    echo "[watch] $dir"
    (cd "$dir" && pnpm exec tsc -p tsconfig.json --watch --preserveWatchOutput) &
  fi
}

if [ -n "${WATCH_LIBS:-}" ]; then
  for lib in $WATCH_LIBS; do
    watch_pkg "/app/libs/$lib"
  done
fi

if [ -n "${WATCH_PACKAGES:-}" ]; then
  for pkg in $WATCH_PACKAGES; do
    watch_pkg "/app/packages/$pkg"
  done
fi

cd "/app/${APP_WORKDIR}"
echo "[watch] nest in /app/${APP_WORKDIR}"
exec pnpm exec nest start --watch
