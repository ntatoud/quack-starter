# Software factory

The agents that turn an issue labelled `factory:ready` into a reviewed PR. Each run reads its task from `origin/main` when it starts, so a change merged here applies from the next run on.

## Tasks

| Task      | Trigger                                                                     | Follows                                    | Thread                                                         |
| --------- | --------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------- |
| Dispatch  | an issue labelled `factory:ready` or `factory:needs-human`; an issue closed | [`tasks/dispatch.md`](tasks/dispatch.md)   | `🤖 🏗️ Implement queue`, one for every run                     |
| Implement | Dispatch launches it; a failed Review messages it again                     | [`tasks/implement.md`](tasks/implement.md) | `🤖 🏗️ <issue title>`, one per issue, in a worktree of its own |
| Review    | a PR opened ready for review, or left draft; `factory:review` added to a PR | [`tasks/review.md`](tasks/review.md)       | `🤖 🔍 <PR title>`, one per run                                |

The skills the runs follow live in `.claude/skills/`: `implement-issue`, `test-first`, `open-pr` and `merge-risk` for Implement, `pr-review` for Review.

## How an issue moves

1. Dispatch claims the oldest unblocked `factory:ready` issue while fewer than 2 carry `factory:building`, and launches its Implement thread.
2. The Implement thread builds the issue, opens a ready PR, and so starts a Review.
3. A failed Review sends its findings to the Implement thread, which fixes or contests each one, then adds `factory:review` to the PR: the next Review reads the answers, drops the findings disproved, and keeps the rest.
4. A Review that passes leaves the PR to a human. The third failed Review hands it to a human instead: `factory:needs-human` on the issue, and a comment on the PR with what is still open.
5. Merging the PR closes the issue, which frees a slot for Dispatch.

## Labels

| Label                 | On    | Meaning                                                                |
| --------------------- | ----- | ---------------------------------------------------------------------- |
| `factory:ready`       | issue | a human hands it to the factory                                        |
| `factory:building`    | issue | an Implement thread builds it or its PR waits; it holds one of 2 slots |
| `factory:needs-human` | issue | a run gave up and said why in a comment                                |
| `factory:human`       | issue | a human builds it                                                      |
| `factory:review`      | PR    | asks for a Review; the Review removes it                               |

## Wiring

Each trigger is a T3 Code scheduled task with a webhook trigger, fed by a GitHub repo webhook, signed with a secret both share. Every task dedupes on `{{headers.x-github-delivery}}` and skips deliveries held over 1440 minutes. Their prompts only point here, so this file is their source: after changing a prompt below, paste it into its task.

### Dispatch

Both tasks post in the `🤖 🏗️ Implement queue` thread (bound, a fresh session per run), and coalesce on `implement-{{body.repository.full_name}}` over 120 seconds.

- **`🤖 🏗️ implement (factory:ready or needs-human label)`**: GitHub event `issues`; filters `body.action` = `labeled`, `body.label.name` in `factory:ready`, `factory:needs-human`.
- **`🤖 🏗️ implement (issue closed)`**: GitHub event `issues`; filter `body.action` = `closed`.

```text
You are a run of the software factory's Dispatch task on ntatoud/quack-starter. Trigger: issue #{{body.issue.number}} {{body.action}} (label `{{body.label.name}}`). Run `git fetch origin main`, then read `git show origin/main:factory/tasks/dispatch.md` and follow it. Read every file it points to the same way, from origin/main.
```

### Review

Each run opens a thread of its own, and coalesces on `{{body.pull_request.number}}-{{body.pull_request.head.sha}}` over 120 seconds. Both filter `body.pull_request.head.repo.full_name` = `ntatoud/quack-starter`.

- **`🤖 🔍 review (PR ready)`**: GitHub event `pull_request`; filters `body.action` in `opened`, `ready_for_review`, and `body.pull_request.draft` = `false`. TRIGGER `ready`.
- **`🤖 🔍 review (factory:review label)`**: GitHub event `pull_request`; filters `body.action` = `labeled`, `body.label.name` = `factory:review`, `body.pull_request.state` = `open`. TRIGGER `label`.

```text
You are a run of the software factory's Review task on ntatoud/quack-starter. PR={{body.pull_request.number}} TRIGGER=<ready or label>. Run `git fetch origin main`, then read `git show origin/main:factory/tasks/review.md` and follow it. Read every file it points to the same way, from origin/main.
```
