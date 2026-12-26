# ADR 0104 — Check the development inputs before installation

- Date: 2026-12-26
- Status: accepted

## Context

The gate checks the manifests and the lock after installation. The tag job of [ADR 0029](0029-release-workflow.md) builds directly. A registry prefix and the word `sha512` alone say little about the archive npm will read. The seven-day rule concerns the day a version enters the lock.

## Options

1. **Native, or do nothing.** npm checks the archive against the lock. It accepts other sources and integrity formats too.
2. **Check the inputs with Node first.** Reuse the two checks and restrict the archive format to the one our lock uses. npm still judges the actual bytes. Keep the online checks of signatures and advisories in CI.

## Measurements

On 2026-12-26 with Node 24.21.0 and npm 11.19.0 on Linux x64, `npm ls --all` passed. `node scripts/check-lockfile.ts` counted 104 entries. Without the root, seven packages and seven links, there are 89 registry entries at 84 distinct sums. For each sum, compare the earliest committer timestamp in `git log --reverse --format='%H %ct' -- package-lock.json` containing it with the version's publication time in the cached npm metadata. The minimum was seven whole days. All 89 matched the registry URL, integrity and licence in that metadata. 69 entries had their archive in npm's local cache and all 69 matched on hashing the bytes. The other 20 are platform options.

`scorecard --local=. --checks=License,Pinned-Dependencies --show-details` (5.7.0) gave 9 and 6. It found LICENSE but did not classify its MIT text. It counted five of ten npm commands as pinned and all 23 action references as pinned. See the [inventory](../supply-chain.md) for installed sizes and release activity.

## Decision

Use option 2 before each workflow installation. Each direct tool must resolve under its own name at its exact version. For registry packages the URL names the package and version, including the actual name behind an alias. Require one canonical base64 encoding of 64 bytes. Accept the install marker only on the optional macOS copy of fsevents. Keep scripts disabled everywhere in CI. Only public access and provenance belong in a published package's `publishConfig`.

Five more commands install from npm outside the gate and the release: two in the beta kit, two in the comparison with dayjs, one in the interoperability tests. Each works in a temporary folder, which does not hold the `.npmrc` of the repository: they ran the scripts of what they installed and took versions published the same day. They now copy that file first, name exact versions, and the comparison checks the integrity of dayjs, once for its two scripts. `check-lockfile.ts` refuses a script or a workflow that installs without it. Their transitive versions stay free, since these experiments answer what a fresh install gets ([ADR 0060](0060-templates-checked-outside-the-gate.md)): run them without credentials, and never feed what they give into a published package. Three more locks would change the experiment and the upkeep.

## Consequences

No installed dependency changes. A different registry layout requires review. A matching digest does not establish who built the archive. Keep the older packages listed in the inventory while their importers need them. The specification supplies types, fsevents is optional, and the remaining quiet packages belong to the test DOM or the packaging linter. Replacing those trees on release frequency alone would discard independent checks.

## Review condition

Revisit when a registry changes archive naming, an importer drops a quiet package, an upstream package is deprecated, or any separate experiment enters CI or supplies release files.
