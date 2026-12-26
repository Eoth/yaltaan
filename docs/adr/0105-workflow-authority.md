# ADR 0105 — Limit workflow permissions and verify the whole release directory

- Date: 2026-12-26
- Status: accepted

## Context

[ADR 0029](0029-release-workflow.md) gives the build job no publication rights. It passes a checksum list as a job output. Both consumers check the listed files, but the GitHub release also uploads the downloaded list itself and takes SBOMs by wildcard. [npm provenance](https://docs.npmjs.com/trusted-publishers/) requires a public repository.

## Options

1. **Native, or do nothing.** Keep the artifact service's transfer checks and the checks of listed files. These leave the exact set of attachments unspecified.
2. **Compare the entire directory against the job output.** Require the same list, bytes and names on both runners with the standard Ubuntu tools. Retain the separate publishing environment.

## Measurements

On 2026-12-26, `actionlint` 1.7.12 with ShellCheck 0.11.0 passed. `zizmor --offline --persona=auditor --no-ignores .github/workflows/*.yml .github/dependabot.yml` 1.33.1 reported four undocumented grants, one read-all default and one missing concurrency group. `scorecard --local=. --checks=Token-Permissions,Pinned-Dependencies --show-details` 5.7.0 counted 22 GitHub action calls and one third-party call, all pinned. Six distinct upstream version tags resolved to the recorded commits by the GitHub commits API.

## Decision

Use option 2. Accept only regular files in the flat directory written by the builder. Both consumers check the list itself against the output, each digest and the complete ordered set of names. A real publication requires a public repository and a pushed release tag. Keep the rehearsal and the manual tag check without publishing. Disable lifecycle scripts explicitly at publication.

Default to read access to contents at most. Only the release publisher and the separate Scorecard analysis can request OIDC. Only the GitHub release can write contents. Only CodeQL and Scorecard can write security events. Keep checkout credentials and package caches disabled. Expressions reach shell commands through the environment. Check the workflow structure with the YAML parser shipped with the pinned formatter and syntax with actionlint.

## Consequences

The checksum list depends on the build job and its reviewed source. Two local builds share the toolchain. They cannot establish independent provenance or make a multi-package publish atomic. The runner image, apt packages and Node patch versions move. Keep testing supported Node lines as they change.

The [Scorecard action](https://github.com/ossf/scorecard-action/blob/v2.4.4/action.yaml) itself names a container by version. The SHA pins the wrapper only. Retain the official action for its authenticated public result, isolated from the build and the npm environment. The [publication rules](https://github.com/ossf/scorecard-action) constrain the actions in this job. Show a badge only once the public API has a result. A local subset is no public score.

## Review condition

Revisit if the action pins its container, the formatter changes its syntax tree, publication moves to another service or a release needs nested files.
