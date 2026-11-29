# 0010: Lint errors ratchet down against a baseline

Accepted, 2026-11-29. After the cookout's lint ratchet (mattpocock/cookout, `scripts/lint-ratchet.ts`). Part of #317.

## Context

A stricter rule fails on every place the code already breaks it. Turning it on meant fixing all of them in the same PR, or not turning it on: a rule too costly to adopt at once stayed off, and the code went on breaking it.

## Decision

- **Lint runs through a ratchet.** `packages/checks/src/lint-ratchet-main.ts` (`pnpm lint`) runs `vp lint --format json`, counts its errors per `<file> <plugin>(<rule>)`, and compares the counts with `lint-baseline.json` at the repo root. A diagnostic that names no rule, an unused disable directive or a parse error, counts under `oxlint(unnamed)`.
- **It fails on a count that grows or a key that appears**, naming the keys: fix the code.
- **It fails on a count below its entry** until the entry is lowered in the same commit: the baseline holds no slack a new error could fill. `pnpm lint:baseline` rewrites the file from the errors as they are.
- **Every lint goes through it.** `pnpm check`, the pre-push hook and CI run it in place of `vp check`'s lint, and the staged hook runs it on the staged files, judging only their entries.
- **The guard reads the baseline.** The lint-config guard (ADR 0009) refuses an entry added to or grown in `lint-baseline.json` against its base without a human's `Lint-approved-by`: it lets more errors pass, as a rule turned down does. An entry removed or lowered passes.

The baseline starts empty: a rule turned on later adds its entries, in a commit the guard asks approval for.

## Considered options

- **Warnings for the new rule, errors later**: rejected. Warnings fail since ADR 0009, and a count of warnings never shrinks by itself.
- **Disable directives on each place**: rejected. Each is a suppression to approve, and nothing counts them down.
- **A baseline that only fails on growth**: rejected. A fixed error would leave slack, and a new one could take its place unseen.

## Consequences

- A PR that fixes a baselined error lowers the baseline in the same commit, or `pnpm check` fails.
- `vp lint` and `vp check` without `--no-lint` still fail on a baselined error: run `pnpm lint`.
