# Contributing

1. Install with `pnpm install`. This also installs the git hooks: before a commit, they format and lint the staged files; before a push, they check, guard the lint config, and typecheck the repo. Then install the browser the component tests run in: `pnpm --filter @quack/form exec playwright install chromium`.
2. Branch from `main`.
3. Before opening a pull request, run `pnpm check`: it runs the lint-config guard, format, lint against `lint-baseline.json` ([ADR 0010](docs/adr/0010-lint-errors-ratchet-down-against-a-baseline.md)), typecheck, fallow and the tests, and ends with `RESULT: PASS`. A change that loosens the lint, grows the lint baseline or adds a suppression needs a maintainer's approval: the trailer `Lint-approved-by: <who, and where>` on the commit that makes it ([ADR 0009](docs/adr/0009-loosening-a-check-needs-a-human-s-approval.md)).

4. Use a [conventional commit](https://www.conventionalcommits.org) title, such as `fix(web): the todo form keeps its draft on error`.
5. Keep a pull request to one problem. CI must pass.

The architecture rules are in [AGENTS.md](AGENTS.md).
