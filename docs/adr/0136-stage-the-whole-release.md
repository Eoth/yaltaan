# ADR 0136 — Stage the whole release before the first approval

- Date: 2026-12-27
- Status: accepted

## Context

This amends [ADR 0029](0029-release-workflow.md). An adapter needs the exact versions of its dependencies. A failed upload can leave it on npm without them. A [published version](https://docs.npmjs.com/policies/unpublish) cannot be replaced. A [staged version](https://docs.npmjs.com/cli/v11/commands/npm-stage/#tag-behavior) also occupies the name and version, but rejecting it frees that pair for another deposit. A trusted publisher can stage a package and cannot inspect the private queue.

## Options

1. **Native, or do nothing.** Publishing in dependency order still exposes an incomplete set on failure. A temporary dist-tag leaves exact versions installable.
2. **Stage and approve one by one.** Approving in dependency order protects each edge but requires eight separate confirmations. Carrying a list of pending deposits across attempts saves uploads at the cost of copying private state into GitHub and keeping it current.
3. **Stage, check all eight, then approve together.** One two-factor challenge where npm offers [batch approval](https://docs.npmjs.com/staged-publishing/). Each item succeeds independently. Repeating an upload after rejection costs less than reconciling two lists.

## Measurements

On 2026-12-27 with Node 24.21.0 and npm 11.19.0, feeding the direct publication loop to `bash -eo pipefail` with eight empty archives and a shell function standing in for npm left one public adapter after a simulated 503 on core. Retry failed on the first file with a version conflict. Both exits were 1.

On the same machine, `npm --offline trust github --help` confirmed the flags below. Adding `--offline --registry=http://127.0.0.1:1 --dry-run --json` to the trust command for each of the eight names gave the sole permission `createStagedPackage` eight times. No live trust relationship or publication was attempted.

`node --test scripts/tests/check-workflows.test.ts` runs the workflow commands against a fake registry for the five states below, interrupts each of eight uploads before and after the deposit and checks partial batches with fast-check. With the eight tarballs from `npm_config_offline=true bash scripts/release-rehearsal.sh --working-tree --out "$out"`, the same 16 interruptions left zero to eight deposits. Rejecting the pending set and retrying reproduced all eight archives byte for byte in all 16 cases. Against a loopback registry, `bash scripts/release-review.sh "$out"` made eight list requests and eight downloads through the real npm CLI. All eight matched.

`wc -l .github/workflows/release.yml scripts/release-review.sh scripts/tests/check-workflows.test.ts` gave 223, 50 and 462 lines with private state copied into GitHub, then 220, 45 and 459 with rejection before retry.

## Decision

Use option 3 for the first release. Reserve each new name with a public, code-free placeholder. With two-factor authentication enabled and npm 11.15.0 or later, grant the workflow staging alone from a signed-in shell.

```bash
(
  set -e
  for p in core temporal schema rules form angular react vue; do
    npm trust github "@yaltaan/$p" --file release.yml --repo Eoth/yaltaan --env npm --allow-stage-publish --yes
    sleep 2
  done
)
```

Check the eight confirmations. [npm requires the first successful publication within two days](https://docs.npmjs.com/trusted-publishers/#trusted-publisher-configuration-expiry). Whether a pending deposit alone validates the connection is unproven. Finish approval within that window or recreate expired connections.

Require a reviewer and restrict deployments to tags matching `v*` on both GitHub environments. Preparation removes the single pre-publication notice from the home page. The tag check refuses any remaining notice in user documentation. Only a pushed release tag in a public repository may stage through the `npm` environment. Both consumers check every file against the build output ([ADR 0105](0105-workflow-authority.md)). The OIDC job runs no checkout, install, lifecycle script or program from the artifact. Use Node 24, npm 11.15.0 or later and provenance.

Read the table for the exact target version. The build orders the archives by their declared dependencies and refuses missing, mismatched or cyclic dependencies. Check every public name and SHA-512 before sending anything. A failed read or missing digest stops the run. A reserved name has public versions other than the target. A pending deposit looks reserved to the workflow.

| State | First pass | Retry | Failure at upload n | Maintainer declines |
|---|---|---|---|---|
| Name absent | Stop before uploads | Reserve first | Stop at preflight | Leave absent |
| Reserved | Stage | Stage | Stop, n may have landed | Leave reserved |
| Pending | Duplicate upload fails | Reject first, then stage | Reject all pending, including any lost reply | Reject in npm |
| Public, same sum | Skip | Skip | Keep | Keep |
| Public, other sum | Stop before uploads | Stop | Stop at preflight | Investigate, never overwrite |

After a staging failure, reject **all pending deposits of this release** in npm, then rerun the failed jobs of the original push. Never infer success from an upload error. Matching public versions are skipped regardless of order.

After successful staging, compare the build notices with a fresh local build of the tag. Run `bash scripts/release-review.sh "$out"` on that local folder while signed in to npm. It checks each local digest, each pending dist-tag and download byte for byte, and the registry digest of any version already public. Check the publishers and selected versions in npm. Approve only the reviewed deposits in one batch with two factors. If the account lacks batches, approve individually in the printed order, confirming each is public before the next. On refusal reject the outstanding deposits and decline the GitHub deployment.

Wait for all versions to be public before approving `npm-release`. That job checks every public digest and downloads every archive to verify its bytes before announcing the release. Retry that job alone if visibility lags. An existing GitHub release must be out of draft and list exactly the expected assets. Inspect an interrupted upload manually.

## Consequences

The maintainer enforces the review and runs one release at a time. With no existing users we accept a gap of a few seconds between packages, possibly longer on failure. A batch can leave any subset public, even an adapter alone. Refresh the results and review the remaining deposits again before approving them. If a deposit is missing, reject the outstanding set and rerun staging. Public versions stay public. Changed bytes require a new version.

## Review condition

Revisit before the next release with existing users, or when npm offers atomic publication or trusted publishing of a new name.
