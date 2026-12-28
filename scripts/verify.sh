#!/usr/bin/env bash
# The verification gate: every check a change passes before it is committed and pushed. The pre-push hook and the
# CI "verify" job run this same script, so a green run here is the verdict CI will give on the same tree.
#
# Every step runs even after an earlier one failed (no `set -e`): a run expected to fail at one step must not hide a
# second failing step. The summary lists each failed step once. A tool that is missing is reported as skipped, never
# taken as a pass.
#
# Usage: bash scripts/verify.sh
set -uo pipefail

cd "$(git rev-parse --show-toplevel)" || exit 1
failures=()
skipped=()
current=""

step() {
  current="$1"
  echo
  echo "== $1 =="
}
failed() {
  [[ " ${failures[*]-} " == *" $current "* ]] || failures+=("$current")
}
# Where each failing test of a log is, its name and the first lines of its error: a long error of the first hides none
# of the others.
failing_tests() {
  awk '/^✖ failing tests:/ { on = 1 } on && /^test at / { left = 7 } on && left > 0 { print; left -= 1 }' "$1"
}
skip() {
  echo "skipped: $1"
  skipped+=("$current: $1")
}

step "node and npm"
node_version=$(node -p 'process.versions.node' 2> /dev/null) || node_version=""
if [ -z "$node_version" ]; then
  echo "node is not installed"
  failed
elif ! node -e '
  const [major, minor, patch] = process.versions.node.split(".").map(Number);
  const at = (n, p) => minor > n || (minor === n && patch >= p);
  process.exit((major === 22 && at(22, 3)) || (major === 24 && at(15, 0)) || major >= 26 ? 0 : 1);'; then
  # The range of devEngines: the Node lines that Angular 22, a development dependency (ADR 0048), runs on; Node runs
  # TypeScript files without a flag from 22.18.
  echo "node $node_version is outside ^22.22.3 || ^24.15.0 || >=26.0.0"
  failed
else
  echo "node $node_version, npm $(npm --version)"
fi

step "dependencies installed as locked"
if [ ! -d node_modules ]; then
  echo "node_modules is missing: run npm ci"
  failed
elif ! npm ls --all > /dev/null; then
  echo "the installed tree differs from package-lock.json: run npm ci"
  failed
else
  echo "ok: installed tree matches package-lock.json"
fi

step "internal references"
bash scripts/check-no-internal-doc-refs.sh || failed

step "commit messages not yet pushed"
# Hooks can be bypassed and history can be replayed; the messages that will be pushed are judged again here.
if upstream=$(git rev-parse -q --verify '@{upstream}' 2> /dev/null); then
  range="$upstream..HEAD"
else
  range="HEAD"
fi
message_file=$(mktemp)
bad_messages=0
for sha in $(git rev-list "$range" 2> /dev/null); do
  git log -1 --format=%B "$sha" > "$message_file"
  if ! bash scripts/check-commit-message.sh "$message_file" 2> /dev/null; then
    echo "$(git rev-parse --short "$sha") $(git log -1 --format=%s "$sha")"
    bash scripts/check-commit-message.sh "$message_file" 2>&1 | sed 's/^/    /'
    bad_messages=1
  fi
done
rm -f "$message_file"
if [ "$bad_messages" = 0 ]; then echo "ok: every message in $range follows the rules"; else failed; fi

step "text format"
bash scripts/check-text-format.sh || failed

step "hidden characters"
node scripts/check-hidden-characters.ts || failed

step "comment hygiene"
bash scripts/check-comment-hygiene.sh || failed

step "file size"
bash scripts/check-file-size.sh || failed

step "roadmap tickets"
bash scripts/check-roadmap-tickets.sh || failed
node scripts/check-roadmap-progress.ts || failed

step "executable scripts"
bash scripts/check-executable-scripts.sh || failed

step "package manifests"
node scripts/check-manifests.ts || failed

step "lockfile: sources, integrity, licences, install scripts"
node scripts/check-lockfile.ts || failed

step "format"
npx --no-install prettier --check . || failed

step "types"
# Files outside the packages (examples, recipes) import them by name, through what they publish under dist/: built from
# nothing first, so that the check never reads a dist/ that a fresh clone lacks or an earlier build left stale.
# A package whose sources need other options than the repository's, the DOM of Angular's declarations for instance,
# has a tsconfig.json of its own, checked after the root's; so have a bench that runs Angular and the site.
types_ok=1
bash scripts/build.sh > /dev/null && npx --no-install tsc -b || types_ok=0
for config in packages/*/tsconfig.json bench/*/tsconfig.json site/tsconfig.json; do
  [ -e "$config" ] || continue
  npx --no-install tsc -p "$config" || types_ok=0
done
if [ "$types_ok" = 1 ]; then echo "ok: types check"; else failed; fi

step "tests"
# The runner's summary is read, not only its exit code: a run that finds no test file exits 0 and reports nothing.
# The adversarial records of the same run are kept for the "adversarial catalogue" step, after the build.
test_log=$(mktemp)
adversarial_records=$(mktemp)
YALTAAN_ADVERSARIAL_RECORDS=1 npm test > "$test_log" 2>&1
test_status=$?
grep '^adversarial-record ' "$test_log" > "$adversarial_records"
grep -E '^ℹ (tests|pass|fail|cancelled|skipped|todo) ' "$test_log"
tests=$(sed -n 's/^ℹ tests \([0-9]*\)$/\1/p' "$test_log")
fails=$(sed -n 's/^ℹ fail \([0-9]*\)$/\1/p' "$test_log")
cancelled=$(sed -n 's/^ℹ cancelled \([0-9]*\)$/\1/p' "$test_log")
if [ "$test_status" != 0 ] || [ "${tests:-0}" -eq 0 ] || [ "${fails:-1}" != 0 ] || [ "${cancelled:-1}" != 0 ]; then
  failing_tests "$test_log"
  [ "${tests:-0}" -eq 0 ] && echo "no test ran"
  failed
fi
rm -f "$test_log"

step "timed harness, alone"
# The harness's timing checks read a clock: run beside the other test files, they would read their load. They run
# here, after the test run, alone, and are judged by the runner's summary like the test run.
timing_log=$(mktemp)
node --test bench/perf/time.serial-test.ts > "$timing_log" 2>&1
timing_status=$?
grep -E '^ℹ (tests|pass|fail) ' "$timing_log"
if [ "$timing_status" != 0 ] || ! grep -q '^ℹ pass [1-9]' "$timing_log" || ! grep -q '^ℹ fail 0$' "$timing_log"; then
  failing_tests "$timing_log"
  failed
fi
rm -f "$timing_log"

step "build"
# The test run above built every package from nothing already; built again here so that this step judges the build on
# its own, whatever the test run did.
bash scripts/build.sh || failed

step "dependency graph"
# After the build: the check reads the modules each package publishes under dist/, and what each build compiles.
node scripts/check-dependency-graph.ts || failed

step "platform baseline"
# After the build: what a package gives another is read from the declarations it publishes under dist/.
node scripts/check-platform.ts || failed

step "contract tags"
# After the build: the check reads the declarations and the modules each package publishes under dist/, and compares
# the reference under docs/reference/ with what their tags give.
node scripts/check-contract-tags.ts || failed

step "growth of the published costs"
# After the build: the works of bench/perf/scales/ run the packages published under dist/. A machine without valgrind
# still checks that each published cost has its work, and reports the count skipped.
scales_log=$(mktemp)
node --disable-warning=ExperimentalWarning scripts/check-scales.ts > "$scales_log" 2>&1
case $? in
  0) tail -n 1 "$scales_log" ;;
  3) skip "$(tail -n 1 "$scales_log")" ;;
  *)
    cat "$scales_log"
    failed
    ;;
esac
rm -f "$scales_log"

step "faults no test catches"
# In the modules of the core changed since what is pushed: each fault planted in their code turns a test red, or is
# written in tests/mutation/ with the reason why none can. On what is pushed already, a job of CI judges them.
if pushed=$(git rev-parse -q --verify origin/main 2> /dev/null); then
  node --disable-warning=ExperimentalWarning scripts/mutate.ts --since "$pushed" || failed
else
  skip "no origin/main to tell what changed"
fi

step "tests as the engines load them"
# The test files changed since what is pushed, bundled as the other engines are given them and played by this Node: a
# test that no engine could load shows here. What each engine gives of them, jobs of CI tell.
if [ -n "$pushed" ]; then
  engines_log=$(mktemp)
  if node --disable-warning=ExperimentalWarning scripts/check-engines.ts --since "$pushed" > "$engines_log" 2>&1; then
    tail -n 1 "$engines_log"
  else
    cat "$engines_log"
    failed
  fi
  rm -f "$engines_log"
else
  skip "no origin/main to tell what changed"
fi

step "issue codes"
# After the build: the check reads the codes the published declarations hold, and every committed version of each
# registry under docs/issue-codes/.
node scripts/check-issue-codes.ts || failed

step "documentation examples"
# After the build: the examples import the packages as an application does, from what they publish under dist/.
node scripts/check-doc-examples.ts || failed

step "documented exports"
# After the build: the exports are read from the published declarations.
node scripts/check-exports-documented.ts || failed

step "stable modules"
# After the build: each promoted module on its record, its limits in the guide and an example.
node scripts/check-stable.ts || failed

step "adversarial catalogue"
# After the build and the tests: every export that runs declares each category, as the test run recorded it.
node scripts/check-adversarial.ts "$adversarial_records" || failed
rm -f "$adversarial_records"

step "import sizes"
# After the build: the library's scenarios bundle what the packages publish.
node scripts/size-report.ts || failed

step "load of the import scenarios"
# After the build: the bundles hold the packages as published. A machine without valgrind reports the count skipped.
load_log=$(mktemp)
node --disable-warning=ExperimentalWarning scripts/check-load.ts > "$load_log" 2>&1
case $? in
  0) tail -n 1 "$load_log" ;;
  3) skip "$(tail -n 1 "$load_log")" ;;
  *)
    cat "$load_log"
    failed
    ;;
esac
rm -f "$load_log"

step "type cost"
# After the build: the usages of the reference project import the declarations the packages publish. A machine without
# valgrind still counts their instantiations, and reports the work of the compiler skipped.
types_log=$(mktemp)
node scripts/type-cost.ts > "$types_log" 2>&1
case $? in
  0) cat "$types_log" ;;
  3) skip "$(tail -n 1 "$types_log")" ;;
  *)
    cat "$types_log"
    failed
    ;;
esac
rm -f "$types_log"

step "package contents"
node scripts/check-package-contents.ts || failed

step "release rehearsal"
# The whole release on a test tag, in a clone of the working tree: tag, version and changelog, two builds identical
# to the byte, the tarballs inspected, SBOMs, a consumer's imports and compilations, then npm's dry run, the only
# part that asks the registry. Without network that part alone is reported skipped; CI runs it online.
rehearsal_log=$(mktemp)
if bash scripts/release-rehearsal.sh --working-tree > "$rehearsal_log" 2>&1; then
  tail -n 1 "$rehearsal_log"
elif grep -q '^release: release files' "$rehearsal_log" &&
  grep -q -E 'ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT' "$rehearsal_log"; then
  skip "the registry cannot be reached for npm's dry run (every other stage passed)"
else
  grep -v '^npm notice' "$rehearsal_log"
  failed
fi
rm -f "$rehearsal_log"

step "test262"
# The judge of the Temporal implementations: a pinned Node and a pinned test262, fetched outside the lockfile. Without
# network the step is reported skipped, the first time only: they stay in the cache.
test262_log=$(mktemp)
bash scripts/test262.sh > "$test262_log" 2>&1
case $? in
  0) tail -n 1 "$test262_log" ;;
  3) skip "$(tail -n 1 "$test262_log")" ;;
  *)
    cat "$test262_log"
    failed
    ;;
esac
rm -f "$test262_log"

step "temporal on the native implementation"
# The tests of the gate run on Node 24, which has no Temporal: the laws of the package also run on the pinned Node.
if temporal_node=$(bash scripts/test262.sh --print-node 2> /dev/null) && [ -x "$temporal_node" ]; then
  temporal_log=$(mktemp)
  "$temporal_node" --import ./scripts/test-env.ts --test 'packages/temporal/src/*.test.ts' > "$temporal_log" 2>&1
  temporal_status=$?
  grep -E '^ℹ (tests|pass|fail) ' "$temporal_log"
  if [ "$temporal_status" != 0 ] || ! grep -q '^ℹ pass [1-9]' "$temporal_log" ||
    ! grep -q '^ℹ fail 0$' "$temporal_log"; then
    failing_tests "$temporal_log"
    failed
  fi
  rm -f "$temporal_log"
else
  skip "the pinned Node with Temporal cannot be fetched"
fi

step "temporal on the second polyfill"
# The same laws on @js-temporal/polyfill, for as long as it is widely installed (ADR 0078), when what they read changed.
laws_log=$(mktemp)
node scripts/temporal-laws.ts > "$laws_log" 2>&1
case $? in
  0) tail -n 1 "$laws_log" ;;
  3) skip "$(tail -n 1 "$laws_log")" ;;
  *)
    cat "$laws_log"
    failed
    ;;
esac
rm -f "$laws_log"

step "audit"
# Both commands ask the registry. Without network the step is reported skipped, never passed; CI runs it online.
audit_log=$(mktemp)
if npm audit --audit-level=low > "$audit_log" 2>&1; then
  tail -n 1 "$audit_log"
  if npm audit signatures > "$audit_log" 2>&1; then
    grep -E 'verified|attestation' "$audit_log" | head -3
  else
    cat "$audit_log"
    failed
  fi
elif grep -q -E 'ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|network' "$audit_log"; then
  skip "the registry cannot be reached"
else
  cat "$audit_log"
  failed
fi
rm -f "$audit_log"

step "workflows"
actionlint_bin=${ACTIONLINT:-$(command -v actionlint 2> /dev/null || true)}
if [ -z "$actionlint_bin" ]; then
  skip "actionlint is not installed (set ACTIONLINT=<path>)"
elif "$actionlint_bin" -shellcheck= .github/workflows/*.yml; then
  echo "ok: workflows pass actionlint"
else
  failed
fi

echo
if [ "${#skipped[@]}" -gt 0 ]; then
  echo "SKIPPED, ${#skipped[@]} check(s):"
  printf '  %s\n' "${skipped[@]}"
fi
if [ "${#failures[@]}" -eq 0 ]; then
  echo "OK"
  exit 0
fi
echo "FAILED, ${#failures[@]} step(s):"
printf '  %s\n' "${failures[@]}"
exit 1
