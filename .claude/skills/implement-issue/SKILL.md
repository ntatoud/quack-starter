---
name: implement-issue
description: Build one issue of this repo test-first, in a software factory run. Implement runs follow it.
disable-model-invocation: true
---

Build the issue that [`factory/tasks/implement.md`](../../../factory/tasks/implement.md) hands you, in slices, each one green before the next.

1. **Read.** The issue with its comments (`gh issue view <n> --comments`), the decisions and the parent issue it links, `AGENTS.md`, `GLOSSARY.md`, the `AGENTS.md` of every package you will change, and the ADRs in `docs/adr/` on the area. Done when you can list every behaviour the issue's "Done when" asks for.
2. **Choose the seams.** The public interfaces your tests go through, each with a one-line note on what it catches and what it misses. Done when the list is written down: the PR's Summary will carry it.
3. **Build.** Follow [test-first](../test-first/SKILL.md): one red test at a seam, the least code that turns it green, then the next slice. After each slice, run the typecheck and that slice's test file (`vp test run <file>` from its package), and commit it with a conventional message ending in `(#<n>)`.
4. **Refactor** once every slice is green, the tests still green after it.

Done when every behaviour listed in step 1 has a green test, or, where no test fits, a line for the PR's Evidence that says how you checked it.
