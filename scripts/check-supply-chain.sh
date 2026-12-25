#!/usr/bin/env bash
# What others have found or could find in what we depend on and in what we have committed, by the two scanners that CI
# installs. Each is first given something it has to refuse, made here and never committed: a scanner that finds nothing
# there, because a flag, a rule or its database is gone, finds nothing anywhere, and its green says nothing.
#
# - advisories: osv-scanner reads each package of package-lock.json, development ones included, against osv.dev, which
#   gathers the advisories of GitHub and of npm, those on malicious packages among them. Needs the network.
# - secrets: gitleaks reads every commit reachable from any branch: a secret removed by a later commit is still there.
#
# It does not see a malicious package that nobody has reported: .npmrc keeps a version a week before we take it.
#
# Usage: scripts/check-supply-chain.sh advisories|secrets...
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Runs the command after the name of what it reads, which it must refuse with code 1, not fail to read.
refuses() {
  local what=$1 code=0
  shift
  "$@" > "$work/log" 2>&1 || code=$?
  if [ "$code" -ne 1 ]; then
    cat "$work/log"
    echo "error: $1 does not refuse $what (code $code): its silence on this repository would say nothing"
    exit 1
  fi
}

advisories() {
  # A version of 2019, under several advisories since.
  cat > "$work/package-lock.json" << 'EOF'
{
  "name": "planted",
  "lockfileVersion": 3,
  "packages": {
    "": { "dependencies": { "lodash": "4.17.11" } },
    "node_modules/lodash": {
      "version": "4.17.11",
      "resolved": "https://registry.npmjs.org/lodash/-/lodash-4.17.11.tgz"
    }
  }
}
EOF
  refuses 'a version under several advisories' osv-scanner scan source --lockfile "$work/package-lock.json"
  grep -q 'GHSA-' "$work/log"
  osv-scanner scan source --lockfile package-lock.json
}

secrets() {
  # In two parts, so that this file holds no key.
  local key="AKIA""Q7ZT4WLN2XVB6KRD"
  git init -q "$work/planted"
  (
    cd "$work/planted"
    git config user.name planted
    git config user.email planted@example.invalid
    git config core.hooksPath /dev/null
    echo "aws_access_key_id = $key" > config
    git add config
    git commit -q -m 'one'
    git rm -q config
    git commit -q -m 'two'
  )
  refuses 'a key that a later commit removes' gitleaks detect --source "$work/planted" --redact
  gitleaks detect --source . --redact --log-opts=--all
}

if [ "$#" -eq 0 ]; then
  echo "usage: scripts/check-supply-chain.sh advisories|secrets..."
  exit 2
fi
for part in "$@"; do
  case $part in
    advisories | secrets) "$part" ;;
    *)
      echo "error: $part: neither advisories nor secrets"
      exit 2
      ;;
  esac
done
