# Software factory

The agents that turn an issue labelled `factory:ready` into a reviewed PR. Each run reads its task from `origin/main` when it starts, so a change merged here applies from the next run on.

## Tasks

| Task      | Trigger                                                                                                    | Follows                                    | Thread                                                         |
| --------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------- |
| Dispatch  | an issue labelled `factory:ready`, `factory:done` or `factory:needs-human`; an issue closed; a daily sweep | [`tasks/dispatch.md`](tasks/dispatch.md)   | `🤖 🏗️ Implement queue`, one for every run                     |
| Implement | Dispatch launches it; a Review with findings messages it again; its PR wakes it                            | [`tasks/implement.md`](tasks/implement.md) | `🤖 🏗️ <issue title>`, one per issue, in a worktree of its own |
| Review    | `factory:review` added to a PR; later rounds, the Implement thread                                         | [`tasks/review.md`](tasks/review.md)       | `🤖 🔍 <PR title>`, one per PR, a fresh context per round      |

The skills the runs follow live in `.claude/skills/`: `implement-issue`, `test-first`, `open-pr` and `merge-risk` for Implement, `pr-review` for Review, and `adhd-writing` for every text both post.

## How an issue moves

1. Dispatch claims the oldest unblocked `factory:ready` issue while fewer than 2 carry `factory:building`, and launches its Implement thread.
2. The Implement thread builds the issue, lowers its merge risk, opens a PR, adds `factory:review` to it, and watches it: only that label starts a Review, so other PRs get none unless a human adds it. The watch wakes the thread on failed checks, conflicts, and a human's comments or reviews, which it fixes or answers until the PR merges.
3. A failed Review sends its findings to the Implement thread, which fixes or contests each one, regrades the PR's Merge risk block when it pushed, then starts the next round in the Review thread, with a fresh context: the next Review reads the answers, drops the findings disproved, resolves their threads on the PR, and keeps the rest.
4. A Review that passes moves the issue to `factory:done`: the PR waits for a human, and its slot goes to the next issue. The third failed Review hands it to a human instead: `factory:needs-human` on the issue, and a comment on the PR with what is still open. Both labels wake Dispatch. Either way, the Review sends its findings left to the Implement thread, which fixes them for the human and asks for no further round.
5. Merging the PR closes the issue, which wakes Dispatch for the issues it unblocked.

## Labels

| Label                 | On    | Meaning                                                                      |
| --------------------- | ----- | ---------------------------------------------------------------------------- |
| `factory:ready`       | issue | a human hands it to the factory                                              |
| `factory:building`    | issue | an Implement thread builds it or answers its Review; it holds one of 2 slots |
| `factory:done`        | issue | its PR passed the Review and waits for a human                               |
| `factory:needs-human` | issue | a run gave up and said why in a comment                                      |
| `factory:human`       | issue | a human builds it                                                            |
| `factory:review`      | PR    | asks for a Review; the Review removes it                                     |

## Wiring

Each trigger is a T3 Code scheduled task with a webhook trigger, fed by a GitHub repo webhook, signed with a secret both share. Every task dedupes on `{{headers.x-github-delivery}}` and skips deliveries held over 1440 minutes. Their prompts only point here, so this file is their source: after changing a prompt below, paste it into its task.

### Dispatch

Both tasks post in the `🤖 🏗️ Implement queue` thread (bound, a fresh session per run), and coalesce on `implement-{{body.repository.full_name}}` over 120 seconds.

- **`🤖 🏗️ implement (factory:ready, done or needs-human label)`**: GitHub event `issues`; filters `body.action` = `labeled`, `body.label.name` in `factory:ready`, `factory:done`, `factory:needs-human`.
- **`🤖 🏗️ implement (issue closed)`**: GitHub event `issues`; filter `body.action` = `closed`.

A third task, **`🤖 🏗️ implement (daily sweep)`**, runs every day at 07:13 with no webhook, in the same thread, and catches what a lost delivery left: a delivery held over 1440 minutes is skipped, and a webhook secret cleared by mistake refuses them all. Its prompt:

```text
You are a run of the software factory's Dispatch task on ntatoud/quack-starter. Trigger: the daily sweep. Run `git fetch origin main`, then read `git show origin/main:factory/tasks/dispatch.md` and follow it. Read every file it points to the same way, from origin/main.
```

```text
You are a run of the software factory's Dispatch task on ntatoud/quack-starter. Trigger: issue #{{body.issue.number}} {{body.action}} (label `{{body.label.name}}`). Run `git fetch origin main`, then read `git show origin/main:factory/tasks/dispatch.md` and follow it. Read every file it points to the same way, from origin/main.
```

### Review

One task, **`🤖 🔍 review (factory:review label)`**: GitHub event `pull_request`; filters `body.action` = `labeled`, `body.label.name` = `factory:review`, `body.pull_request.state` = `open`, `body.pull_request.head.repo.full_name` = `ntatoud/quack-starter`. The label opens a thread of its own, and later rounds run in it: the Implement thread sends this prompt there with a fresh context. Each run coalesces on `{{body.pull_request.number}}-{{body.pull_request.head.sha}}` over 120 seconds.

```text
You are a run of the software factory's Review task on ntatoud/quack-starter. PR={{body.pull_request.number}}. Run `git fetch origin main`, then read `git show origin/main:factory/tasks/review.md` and follow it. Read every file it points to the same way, from origin/main.
```
