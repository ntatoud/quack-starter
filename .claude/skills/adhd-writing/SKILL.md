---
name: adhd-writing
description: Shape every text the factory posts on a PR or an issue (review, finding, reply, comment, prose of a PR body) for a reader with ADHD. Review and Implement runs follow it.
disable-model-invocation: true
---

The reader of a PR has ADHD: what is off screen is forgotten, the next action must be obvious, and a long comment gets skimmed past. Every text you post is shaped for that reader, inside the template that asks for it.

## Rules

1. **Action first.** A finding opens with its fix, a reply with its outcome (`Fixed in <sha>`, `Contested`, `Left`), a hand-off with what the human must decide.
2. **Short.** One idea per sentence, two sentences of explanation at most. A finding comment fits in 60 words, a reply in 40, title and IDs included.
3. **Concrete.** Point at a `path:line`, a test name, or the input that fails, so the reader checks it instead of rereading the code.
4. **New information only.** The title, the diff, and the finding a reply answers are already on screen: write what they leave out.
5. **Five at most.** A list shows its five items that matter most; the rest go under `<details><summary>+N more</summary>`.
6. **Plain.** Start on the content and stop when it is said: no praise, no recap, no closing line, no em dashes.

## Shapes

A finding comment:

```markdown
**<ID> · <kind> · <title>**
**Fix:** <one sentence, an action>
<one or two sentences: the failure, the rule, or the spec line, at its path:line>
```

A reply under a finding:

```markdown
Fixed in <sha>: <what changed, one sentence>.
Contested: <the evidence, a path:line or a test>. <why the finding misreads it, one sentence>
Left: <why, one sentence>.
```

A review body: its first line, then one line per finding, `<ID> · <kind> · <title> (<path:line>)`. A pass with no findings is the first line alone.

Done when every text you post fits its word budget and its first line says what to do or what happened.
