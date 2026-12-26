#!/usr/bin/env bash
# Compares dayjs and its plugins with the native Temporal and temporal-polyfill, java.time as the referee, on generated
# cases. dayjs stays out of the lockfile and of the gate, in a temporary folder removed at the end: it is compared, not
# used. Needs a JDK on PATH (javac, java) and the Node pinned by scripts/test262.sh.
#
# Usage: tests/compare-dayjs/run.sh [--write]    --write rewrites docs/comparisons/dayjs.md
set -euo pipefail

root=$(git rev-parse --show-toplevel)
cd "$root"
node_bin=$(bash scripts/test262.sh --print-node)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

bash tests/compare-dayjs/install-dayjs.sh "$work"
bash scripts/build.sh > /dev/null
javac -d "$work/classes" tests/compare-dayjs/Oracle.java
TZ=UTC "$node_bin" --disable-warning=ExperimentalWarning tests/compare-dayjs/compare.mjs \
  --dayjs "$work" --java "$work/classes" "$@"
