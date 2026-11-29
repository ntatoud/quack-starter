---
name: open-pr
description: "Write the body of a PR opened by the software factory. Implement runs follow it."
disable-model-invocation: true
metadata:
  credits:
    skill: show-me
    author: Dex Horthy
    organisation: Humanlayer
    url: "https://github.com/humanlayer/skills/blob/main/plugins/show-me/skills/show-me/SKILL.md"
---

Use this template for the PR body:

```markdown
## Summary

<diagram, diff-sketch, or tree>

## Evidence

- **Before:** <screenshot/output/failing test run>
  **After:** <screenshot/output/passing test run>

<Merge risk block from the merge-risk skill>
```

## Sections

Write the prose as [adhd-writing](../adhd-writing/SKILL.md) says. Use the user's domain language from `GLOSSARY.md`.

### Summary

Pick the smallest view that makes the key point clear:

- **Pseudocode:** logic or an algorithm.
- **Call tree:** runtime control flow.
- **Component tree:** UI structure, with the state and module boundaries that matter.
- **File tree:** file responsibility or a broad refactor, kept shallow.
- **Mermaid:** component interaction, control flow, or data flow.
- **Diff:** what changes, when the surrounding shape already exists. Match the diff shape to the topic: component, file layout, call tree, or control flow.
- **Whole block:** most of it is new, omitted context would hide ownership or order, or the reader needs a copyable target shape.

[`VISUALS.md`](VISUALS.md) has an example of each view.

Place each visual next to the short text it supports. Keep only the calls, files, props, states, and boundaries a reviewer needs to understand the change. One or two views usually carry a PR.

### Evidence

Concrete evidence that the change works, as a before and after:

- **Screenshots** are best for a visual change, when the environment can take them.
- **Execution** comes next: test results or console output. Show the exact test that failed before and passes now, as pseudocode.

### Merge risk

Write this section last: its Verification grade rates the Evidence above. Follow [merge-risk](../merge-risk/SKILL.md) in body mode on this branch, and paste its block as the final section. The block carries the door and blast radius with the graded table.
