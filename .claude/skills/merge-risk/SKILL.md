---
name: "merge-risk"
description: "Grade the risk of merging a PR. open-pr follows it for the last section of a PR body."
disable-model-invocation: true
metadata:
  credits:
    skill: pr
    author: Matt Pocock
    url: "https://github.com/mattpocock/skills/blob/main/skills/engineering/pr/SKILL.md"
---

Two modes produce the same [Merge risk block](#merge-risk-block):

- **Body mode:** [open-pr](../open-pr/SKILL.md) sends you here while it drafts a PR body. Your inputs are the branch diff against its base and the drafted Summary and Evidence. Return the block; open-pr puts it at the end of the body.
- **Comment mode:** you run on an open PR (a number, a URL, or the current branch's PR). Post the block as a PR comment, unless the user asks you to hold it.

## Steps

1. **Gather.** In body mode you already hold the inputs. In comment mode, read the PR from GitHub at its latest head commit:

   ```sh
   gh pr view <pr> --json number,url,title,body,baseRefName,headRefOid,files,closingIssuesReferences,reviews,comments
   gh pr diff <pr>
   gh pr checks <pr>
   ```

   Read the linked issues, and the changed files at `headRefOid` wherever the diff hides context. Base every grade on the code at head; earlier merge-risk comments are history, not input.

2. **Grade.** Give every [category](#categories) a [grade](#grades), and list every gap that lowers it.
3. **Score.** Compute the [overall grade](#score).
4. **Write the block.** Done when each row has a grade and its gaps, and the Door line agrees with the Rollback cost row.
5. **Post** (comment mode). Write the block to a temp file with its heading demoted to `###`, add the footer `<sub>Assessed at <short headRefOid>.</sub>`, and run `gh pr comment <pr> --body-file <file>`. Each run posts a new comment, so every push keeps its own rating. Done when you reply with the comment URL and the overall grade.

## Grades

One scale for every category and the overall grade:

- **✅ good:** fine as is.
- **👀 decent:** worth a look before merging.
- **⚠️ poor:** act on it before merging.
- **➖ N/A:** the category doesn't apply; it counts as ✅ good.

## Categories

What ✅ good means for each:

- **Alignment:** Code aligns with the description and source issue, when present. Behavior assumptions and drive-bys must be documented.
- **Impact:** Scope is small, contained, and away from sensitive code paths. Medium scope is 👀 decent; large scope is ⚠️ poor.
  - Weigh the **blast radius**: everything the change could break, such as layout shift, breakages for consumers, or mobile responsiveness.
  - Sensitive areas carry outsized risk regardless of diff size: auth, permissions, payments, PII, secrets, data migrations, dependency bumps, and infra or config changes. Flag any that are touched, and call out anything that widens access, weakens validation, or logs sensitive data.
- **Verification:** Behavior is verified, where applicable.
  - Changes to the user experience **need** end-to-end proof as screenshots or recordings. Changes that could meaningfully affect performance **need** profiling. Before-and-after evidence beats standalone proof. Missing coverage rates poor.
  - Edge cases are tested, or documented when they aren't; when only documentation is present, review the code closely and link the relevant lines.
  - Failing or missing CI checks count against verification.
- **Rollback cost:** This is the **door**: you can walk back through a two-way door, but not a one-way door.
  - **✅ good, two-way door:** a revert restores the previous state.
  - **👀 decent, two-way door with a cost:** a revert works but needs follow-up, such as a data fix, a cache purge, or a coordinated deploy.
  - **⚠️ poor, one-way door:** destructive or hard-to-reverse changes, such as dropped data, a published API or schema that consumers adopt, or sent emails.
- **Error detection (➖ N/A when nothing can fail at runtime):** If this breaks in production, someone finds out before users report it: critical flows are monitored, and no swallowed errors or fallbacks hide breakage.

## Score

Grade points: ⚠️ = 3, 👀 = 2, ✅ = 1.

Weights: Impact 2, Verification 2, Rollback cost 1.5, Error detection 1, Alignment 1.

Score = Σ(points × weight) / Σ(weights). Overall grade: ✅ good below 1.5, 👀 decent from 1.5 to below 2.25, ⚠️ poor from 2.25.

The score stays internal; the block shows only the overall grade.

## Merge risk block

One short line per Gaps cell, `-` when there is none. Link files by repo-relative path.

```markdown
## Merge risk

**Overall:** <✅ good | 👀 decent | ⚠️ poor>

**Door:** <two-way | two-way with a cost | one-way>. <one sentence: what a revert does, or why it can't undo the merge>

**Blast radius:** <one word>. <one sentence: what could break, and for whom>

| Category        | Grade           | Gaps   |
| --------------- | --------------- | ------ |
| Alignment       | <emoji> <grade> | <gaps> |
| Impact          | <emoji> <grade> | <gaps> |
| Verification    | <emoji> <grade> | <gaps> |
| Rollback cost   | <emoji> <grade> | <gaps> |
| Error detection | <emoji> <grade> | <gaps> |
```
