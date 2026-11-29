# 0009: Loosening a check needs a human's approval

Accepted, 2026-11-29. After the cookout's lint-config guard (mattpocock/cookout, its ADR 0109).

## Context

Agents write most of the code, and a check that fails can be passed two ways: fix the code, or turn the check down. Nothing told the two apart. A rule could be set to `off` in `vite.config.ts`, a path added to the `allow` list of `quack/test-placement`, an `oxlint-disable` added to a line, and CI went green. Lint warnings never failed a run, and two `oxlint-disable` directives that disabled nothing had landed unseen.

## Decision

- **Warnings fail.** Every lint category is `error`, `options.denyWarnings` fails a run on any warning, and `options.reportUnusedDisableDirectives` fails it on a directive that disables nothing.
- **A directive is narrow.** `quack/disable-directives` lets a directive cover one line only, name its rules and say why after `--`, and refuses one that names a rule of its `never` list: the rules that hold the architecture and the safety of the SQL. `typescript/ban-ts-comment` refuses `@ts-ignore` and `@ts-nocheck`, and a `@ts-expect-error` without its reason.
- **The guard.** `packages/checks/src/lint-guard-main.ts` (`pnpm lint-guard`) judges the working tree against its merge base with `origin/main`, or with the PR's base in CI. It refuses:
  - a looser `lint` block of `vite.config.ts`, which it imports at both commits as the linter does: a rule or a category turned down, a rule removed or added below `error`, rule options that add an entry or change in a way it cannot judge, a plugin removed, an override added or widened that turns a rule down, any other setting that gains an entry or changes;
  - a looser `.fallowrc.jsonc`: a rule turned down, an entry, ignore, or other setting added or changed;
  - an added suppression: `oxlint-disable`, `eslint-disable`, `@ts-ignore`, `@ts-nocheck`, `fallow-ignore`, `@expected-unused`, and `@ts-expect-error` outside a test, where a type test expects the error on purpose;
  - a change to an existing rule of `@quack/oxlint-plugin`, a line gone from its `index.ts`, which registers the rules, or a change to the guard itself. A new rule passes;
  - a change to what runs the checks: the root scripts `check`, `lint`, `lint-guard`, `fallow`, `test`, `typecheck`, `typecheck:ci` and `fmt:check`, the `staged` block of `vite.config.ts`, or a hook in `.vite-hooks/`.

  It reads suppressions in code files only (`.js`, `.ts` and their kinds), not in docs, generated files or vendored skills, which quote them. A directive may name a core rule with or without `eslint/`, and the `never` list holds either way.

  What tightens passes. What it cannot tell tightens counts as a loosening.

- **Approval is a commit trailer.** A file's findings pass when the newest non-merge commit since the base that changes the file carries `Lint-approved-by: <who, and where>`, and the file has no change left uncommitted: a later change asks again. Only the human who approved writes it; an agent asks for it in its PR.
- **`pnpm check` runs everything.** The guard, `vp check`, typecheck, fallow and the tests, every one even after a failure, then `RESULT: PASS` or `RESULT: FAIL (<steps>)`. The pre-push hook runs the guard too, and CI runs it on every PR in the Lint job.
- **GitHub backs it.** CODEOWNERS names the owner of the configs, the root `package.json`, each package's `vite.config.ts`, the lint plugin, the guard, the hooks and the workflows; the ruleset on `main` requires CI to pass and the code owner's review.

## Considered options

- **A trailer anywhere in the PR**: rejected, as one approval would cover loosenings it never named.
- **fallow's `added-suppression` (`fallow audit`)**: it finds added suppressions, but has no way to approve one.
- **Judge the diff's text instead of the config's value**: rejected. The config is TypeScript that spreads a plugin's rules and shares constants; only its value says what the linter runs.

## Consequences

- Agents push as their human's GitHub account, so GitHub cannot tell an agent's commit or review from the human's: the trailer is a convention the checks make visible, not a proof. A trailer an agent wrote is a finding for the Review.
- A PR that adds a tested interface adds a path to the `allow` list of `quack/test-placement`, and so needs an approval, as ADR 0008 means it to.
