#!/usr/bin/env bash
# Read-only review on the maintainer's machine. OIDC cannot inspect deposits (ADR 0136).
# Usage: bash scripts/release-review.sh <local release folder>
set -euo pipefail

work=''
finish() {
  if (( $? != 0 )); then echo "Approve nothing. Resolve the error and run this review again." >&2; fi
  if [[ -n $work ]]; then rm -rf "$work"; fi
}
trap finish EXIT
out=$(cd "${1:?pass the folder built from the tag}" && pwd)
work=$(mktemp -d)
cd "$work"
version=$(jq -er '.version' "$out/release.json")
tag=$(jq -er '.distTag' "$out/release.json")
rows=$(jq -er '.tarballs[] | [.name, .file, .integrity] | @tsv' "$out/release.json")
order=()
while IFS=$'\t' read -r name file sum; do
  [[ $name =~ ^@yaltaan/[a-z0-9-]+$ && $file == "yaltaan-${name#*/}-$version.tgz" ]]
  echo "Checking $name@$version ($tag)"
  actual=$(openssl dgst -sha512 -binary "$out/$file" | openssl base64 -A)
  [[ sha512-$actual == "$sum" ]]
  id=$(npm stage list "$name" --json | jq -er --arg n "$name" --arg v "$version" --arg tag "$tag" '
    map(select(.packageName == $n and .version == $v))
    | if length == 0 then "-"
      elif length == 1 and .[0].tag == $tag then .[0].id
      else error("unexpected deposit or dist-tag for " + $n) end')
  if [[ $id == - ]]; then
    curl -fsS --max-time 30 --max-filesize 16777216 "https://registry.npmjs.org/${name/\//%2f}" |
      jq -e --arg v "$version" --arg sum "$sum" '
        .versions[$v].dist.integrity == $sum or error("missing or different public archive")' > /dev/null
  else
    [[ $id =~ ^[a-zA-Z0-9-]+$ ]]
    mkdir "$id"
    (cd "$id" && npm stage download "$id" && cmp "$out/$file" ./*.tgz)
    order+=("$name $id")
  fi
done <<< "$rows"
if ((${#order[@]})); then
  printf '%s\n' "${order[@]}"
  echo "Everything matches. Check publishers, then approve the batch with 2FA or approve in the order above."
else
  echo "Everything matches and is already public. Proceed to the npm-release environment on GitHub."
fi
