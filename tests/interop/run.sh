#!/usr/bin/env bash
# Checks Standard Schema in both directions on the same inputs (ADR 0107), then the reactive recipes, form states
# and Angular templates. The disposable project uses the workspace versions where available and the local packages
# as tarballs. Angular's compiler needs TypeScript 6, so both versions can check the same schema consumers here.
#
# Usage: tests/interop/run.sh
set -euo pipefail

root=$(git rev-parse --show-toplevel)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

cd "$root"
bash scripts/build.sh >/dev/null
npm pack --workspace packages/core --workspace packages/schema --workspace packages/rules --workspace packages/form \
  --pack-destination "$work" --silent >/dev/null

cd "$work"
printf '{ "name": "yaltaan-interop", "version": "0.0.0", "private": true, "type": "module" }\n' >package.json
cp "$root/.npmrc" .
# shellcheck disable=SC2046 # one word per package, by construction
npm install --no-audit --no-fund --ignore-scripts --save-exact \
  $(node -e '
    const { devDependencies } = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    const names = Object.keys(devDependencies).filter((name) => name.startsWith("@angular/"));
    names.push("rxjs", "jsdom", "fast-check", "valibot");
    const { version } = require(process.argv[2]);
    const angular = devDependencies["@angular/compiler"];
    const exact = names.map((name) => name + "@" + devDependencies[name]);
    console.log([...exact, "@angular/compiler-cli@" + angular, "typescript@" + version].join(" "));
  ' "$root/package.json" "$root/node_modules/@typescript/typescript6") \
  @tanstack/form-core@1.33.5 vue@3.5.44 zod@4.6.7 arktype@3.0.11
npm install --offline --no-audit --no-fund --ignore-scripts --save-exact ./*.tgz

cp "$root/tests/interop/orders.mts" .
for compiler in "$root/node_modules/.bin/tsc" node_modules/.bin/tsc; do
  "$compiler" --noEmit --strict --exactOptionalPropertyTypes --noUncheckedIndexedAccess \
    --module nodenext --target es2023 orders.mts
done

node "$root/tests/interop/recipes.mjs" "$root/docs/guide/en/reactive.md" "$root/docs/guide/fr/reactive.md"
for engine in standard-schema angular tanstack reactive-angular reactive-vue \
  form-states form-arrays form-async form-rules form-conditions form-server; do
  cp "$root/tests/interop/$engine.mjs" .
  node "$engine.mjs"
done
cp "$root/tests/interop/templates.mjs" .
node templates.mjs "$root"
