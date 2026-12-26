#!/usr/bin/env bash
# Judges the Temporal implementations by test262, and the functions of the library that follow methods of the language:
# fetches a pinned Node (the native Temporal), a pinned commit of test262 and a pinned @js-temporal/polyfill, checks
# them against the sums written here, then runs scripts/test262.ts, which compares each implementation with its table
# in docs/test262/. None goes through npm: they never enter the lockfile. A false test is seen twice: a change in the
# fetched files fails the sum, and a witness run makes one test false for each judge, and must fail the comparison.
#
# The run is skipped when nothing it reads has changed since the last green run on this machine; CI, with an empty
# cache, always runs it. Exit status: 0 same results, 1 different results or a wrong sum, 3 it could not run.
#
# Usage: scripts/test262.sh [--write | --print-node | --print-js-temporal]
#   --write               rewrites the tables after a change of a pin
#   --print-node          fetches the pinned Node if needed and prints its path
#   --print-js-temporal   fetches the pinned @js-temporal/polyfill if needed and prints the path of its module
set -uo pipefail

node_version=26.12.1
node_sum=6170b2d474e1c626f43cff3adc118df9fe3b573258a4fc3d850c8dbc6b079bbd
test262_commit=0b4e0812022b18236b5276d2804948fdd9f71603
test262_digest=0f38f7377bdf041dc92d6715bffe37c8737b0e7195761fdd1a379a479e51484b
# The folders of its tests that are run: another list has another sum, and another folder of the cache.
test262_tests=(built-ins/Temporal intl402/Temporal built-ins/Iterator/zip built-ins/Iterator/prototype/chunks
  built-ins/Iterator/prototype/windows)
js_temporal_version=0.5.1
jsbi_version=4.3.2 # its only dependency
js_temporal_digest=7a9054000b133585697d209caa22e85962bf188c2c37c26ba53a5ce046441fa2

cd "$(git rev-parse --show-toplevel)" || exit 1
cache=${XDG_CACHE_HOME:-$HOME/.cache}/yaltaan
test262=$cache/test262-${test262_commit:0:12}-${test262_digest:0:12}
js_temporal=$cache/js-temporal-$js_temporal_version-${js_temporal_digest:0:12}

cannot_run() {
  echo "$1"
  exit 3
}

# The sum of every file of these entries of a folder: `<folder> <entry>...`.
tree_digest() {
  (cd "$1" && find "${@:2}" -type f | LC_ALL=C sort | xargs -d '\n' sha256sum | sha256sum | cut -d' ' -f1)
}

fetch_node() {
  local archive="node-v$node_version-linux-x64.tar.xz" work
  [ "$(uname -sm)" = "Linux x86_64" ] || cannot_run "no pinned Node for $(uname -sm)"
  work=$(mktemp -d)
  if ! curl -fsSL -m 300 -o "$work/$archive" "https://nodejs.org/dist/v$node_version/$archive"; then
    rm -rf "$work"
    cannot_run "nodejs.org cannot be reached to fetch Node $node_version"
  fi
  if ! (cd "$work" && echo "$node_sum  $archive" | sha256sum --check --strict --quiet); then
    rm -rf "$work"
    echo "error: the archive of Node $node_version does not match its pinned sum" >&2
    exit 1
  fi
  mkdir -p "$cache"
  tar -xJf "$work/$archive" -C "$cache"
  rm -rf "$work"
}

fetch_test262() {
  local partial="$test262.partial" root="test262-$test262_commit"
  rm -rf "$partial"
  mkdir -p "$partial"
  if ! curl -fsSL -m 300 "https://codeload.github.com/tc39/test262/tar.gz/$test262_commit" |
    tar -xz -C "$partial" --strip-components=1 --wildcards \
      "$root/harness/*" "$root/LICENSE" "$root/features.txt" "${test262_tests[@]/#/$root/test/}"; then
    rm -rf "$partial"
    cannot_run "github.com cannot be reached to fetch test262"
  fi
  mv "$partial" "$test262"
}

fetch_js_temporal() {
  local partial="$js_temporal.partial" package name
  rm -rf "$partial"
  for package in "@js-temporal/polyfill@$js_temporal_version" "jsbi@$jsbi_version"; do
    name=${package%@*}
    mkdir -p "$partial/node_modules/$name"
    if ! curl -fsSL -m 300 "https://registry.npmjs.org/$name/-/${name##*/}-${package##*@}.tgz" |
      tar -xz -C "$partial/node_modules/$name" --strip-components=1; then
      rm -rf "$partial"
      cannot_run "registry.npmjs.org cannot be reached to fetch $package"
    fi
  done
  mv "$partial" "$js_temporal"
}

need_js_temporal() {
  local digest
  [ -d "$js_temporal" ] || fetch_js_temporal
  digest=$(tree_digest "$js_temporal" node_modules)
  if [ "$digest" != "$js_temporal_digest" ]; then
    echo "error: $js_temporal differs from what npm published (sum $digest): remove the folder" >&2
    exit 1
  fi
}

if [ "${1:-}" = --print-js-temporal ]; then
  need_js_temporal
  echo "$js_temporal/node_modules/@js-temporal/polyfill/dist/index.esm.js"
  exit 0
fi
node_bin=${YALTAAN_NODE26:-$cache/node-v$node_version-linux-x64/bin/node}
[ -x "$node_bin" ] || fetch_node
[ "$("$node_bin" -v)" = "v$node_version" ] || cannot_run "$node_bin is not Node $node_version"
if [ "${1:-}" = --print-node ]; then
  echo "$node_bin"
  exit 0
fi
[ -d "$test262" ] || fetch_test262
digest=$(tree_digest "$test262" harness test LICENSE features.txt)
if [ "$digest" != "$test262_digest" ]; then
  echo "error: $test262 differs from the commit it should hold (sum $digest): a test was changed; remove the folder" >&2
  exit 1
fi

need_js_temporal

run() {
  "$node_bin" scripts/test262.ts --root "$test262" --commit "$test262_commit" --js-temporal "$js_temporal" "$@"
}

if [ "${1:-}" = --write ]; then
  run --write
  exit
fi

stamp=$cache/test262-green
# The functions judged are read as they are built, whatever the files they come from.
judged=$("$node_bin" scripts/test262.ts --print-code) || exit 1
key=$( (echo "$judged" && cat scripts/test262.sh scripts/test262.ts scripts/lib/test262*.ts docs/test262/* \
  node_modules/temporal-polyfill/global.js node_modules/temporal-polyfill/full/global.js \
  node_modules/esbuild-wasm/package.json) | sha256sum | cut -d' ' -f1)
if [ "$(cat "$stamp" 2> /dev/null)" = "$key" ]; then
  echo "ok: test262 tables unchanged, same inputs as the last green run on this machine."
  exit 0
fi
run || exit 1

# One witness for each way an implementation reaches a realm: `<implementation> <test made false>`.
log=$(mktemp)
while read -r implementation witness; do
  run --implementation "$implementation" --falsify "$witness" > "$log" 2>&1 < /dev/null
  status=$?
  if [ "$status" != 1 ] || ! grep -q "^+ $witness	" "$log"; then
    cat "$log"
    rm -f "$log"
    echo "error: a test made false on purpose did not fail the comparison of $implementation" >&2
    exit 1
  fi
done << 'EOF'
native built-ins/Temporal/PlainDate/from/argument-string
iterator built-ins/Iterator/zip/basic-shortest
EOF
rm -f "$log"
mkdir -p "$cache"
echo "$key" > "$stamp"
echo "ok: test262 gives the tables of docs/test262, and a test made false on purpose fails the comparison."
