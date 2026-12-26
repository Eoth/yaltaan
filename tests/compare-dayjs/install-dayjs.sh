#!/usr/bin/env bash
# Installs the dayjs that this folder compares and measures into an empty folder, apart from the lockfile, and checks it
# against the sum npm published.
#
# Usage: tests/compare-dayjs/install-dayjs.sh <empty folder>
set -euo pipefail

dayjs_version=1.11.23
dayjs_integrity=sha512-QDTCU0M0MxR3hQfnlDJfwekQiaanm1ubOD231u73WBckQ/fsamwRLiE2GBz6D3a/xF1NgfiDLJjXBa1hYOYTtQ==

root=$(git rev-parse --show-toplevel)
cp "$root/.npmrc" "$1"
cd "$1"
printf '{ "name": "compare-dayjs", "version": "0.0.0", "private": true }\n' > package.json
npm install --no-audit --no-fund --save-exact --silent "dayjs@$dayjs_version"
found=$(node -p "require('./package-lock.json').packages['node_modules/dayjs'].integrity")
if [ "$found" != "$dayjs_integrity" ]; then
  echo "error: dayjs $dayjs_version has integrity $found, not the pinned one" >&2
  exit 1
fi
