# Supply chain review

2026-12-26, Linux x64, Node 24.21.0, npm 11.19.0. [ADR 0104](adr/0104-development-inputs.md) covers the inputs and separate experiments. [ADR 0105](adr/0105-workflow-authority.md) covers the workflow grants and the release.

## Development tree

All 21 direct tools have exact versions. All 89 external lock entries matched the cached npm metadata for URL, licence and SHA-512. Node verified 89 [registry signatures](https://docs.npmjs.com/about-registry-signatures/) over `name@version:integrity` with the [registry keys](https://registry.npmjs.org/-/npm/v1/keys), including 14 on versions published before their signing key expired. The 69 installed entries matched the cached archives by digest and their installed manifests by name, version and licence. The remaining 20 are platform options. The sole install hook is `node-gyp rebuild` on optional Darwin-only fsevents. npm ignores it.

| Installed directories, including nested packages | Bytes |
|---|---:|
| TypeScript 7.0.2 with Linux binary, typescript6 6.0.2 with compiler 6.0.3 | 54,800,920 |
| Angular common, compiler, core, forms and platform-browser 22.3.0 | 30,081,199 |
| jsdom 31.0.1 | 18,792,316 |
| esbuild-wasm 0.28.2 | 14,532,821 |
| Prettier 3.10.1 | 11,442,158 |
| @rollup/wasm-node 4.68.8 | 5,194,213 |
| web-features 3.50.0 | 5,059,759 |
| rxjs 7.8.2 | 4,589,761 |
| es-toolkit 1.53.2 | 4,357,080 |
| @types/node 22.20.5 | 2,438,360 |
| valibot 1.5.0 | 1,865,457 |
| fast-check 4.11.0 | 1,540,727 |
| temporal-polyfill 1.0.8 | 1,067,038 |
| @preact/signals-core 1.14.5 | 269,115 |
| publint 0.3.25 | 251,076 |
| @standard-schema/spec 1.1.0 | 22,634 |

The full tree including hoisted packages and npm metadata takes 156,540,710 bytes excluding caches. The lock has 50 MIT, 27 Apache-2.0, six 0BSD, two ISC, two BSD-2-Clause, one BSD-3-Clause and one BlueOak-1.0.0 entries.

For 75 entries the cached npm history showed a release within a year. Review the other 14 at the next update. They are the specification, fsevents, nine jsdom dependencies (decimal.js, is-alphabetical, is-alphanumerical, is-decimal, is-potential-custom-element-name, punycode, saxes, xml-name-validator, xmlchars) and three under publint (mri, picocolors, sade). No cached version reviewed was marked deprecated. Release activity is a proxy for maintenance.

React, React DOM, their types and TanStack Form joined the tree after this review, for the bridge and its trial ([ADR 0100](adr/0100-react-development-dependencies.md)): all MIT, no lifecycle script, their signatures checked by the audit of the gate like the others. The figures above leave them out. So do the validators and engines of `tests/interop/`, installed in a folder of their own by a job of CI that holds no secret ([ADR 0107](adr/0107-standard-schema-in-form-engines.md)).

## Automation and release

Five workflows make 25 action calls at six verified upstream commits. Checkout drops credentials. setup-node disables package caching. Commands take event values through environment variables. No workflow requests a stored secret. Dependabot proposes npm and Actions changes monthly with a seven-day cooldown. The CI downloads of actionlint, gitleaks and osv-scanner carry SHA-256 pins. Node, test262 and the second Temporal polyfill have separate checksums outside the lock.

The two rehearsal builds produced six byte-identical tarballs. Inspection, six CycloneDX inventories, offline consumer checks on both compilers and six offline npm dry runs passed. npm treated `release/pkg-1.0.0.tgz` as a GitHub shorthand. The publisher now uses `./release/`. Both download jobs reject a changed list, changed bytes and extra files. The tarball inspection requires the declaration of every reached JavaScript module. Only the public type graph is compiled as a consumer. The internal declaration of the async helper `share` refers to `AbortController`, absent from an ES-only type environment.

## Replay

From a populated checkout, with actionlint 1.7.12, ShellCheck 0.11.0, zizmor 1.33.1 and Scorecard 5.7.0 on PATH, run the following.

```bash
node scripts/check-install.ts
npm ls --all
du -sb --exclude=.cache --exclude=.vite --exclude=.vitest-cache node_modules
bash scripts/build.sh
node --test scripts/tests/{check-install,check-workflows,check-lockfile,check-manifests,check-package-contents,release-workflow,release}.test.ts
actionlint
zizmor --offline --strict-collection --persona=auditor --no-ignores .github/workflows/*.yml .github/dependabot.yml
scorecard --local=. --checks=Dependency-Update-Tool,License,Pinned-Dependencies,Security-Policy,Token-Permissions --show-details
```

actionlint and zizmor passed. Local Scorecard gave 10 for updates, policy and permissions, 9 for licence detection and 6 for pinning. For the standard rehearsal, `bash scripts/release-rehearsal.sh --working-tree` creates a temporary commit and tag and queries npm. The offline review ran the stages separately without either Git operation.

The local checks cannot confirm the live repository settings, environment approval, OIDC exchange, published provenance or public badge. They do not review upstream code, detect unpublished advisories, or validate the 27 advertised attestations. CI checks advisories and runs `npm audit signatures` online. Registry signatures bind metadata to npm. They say nothing about the upstream source revision.
