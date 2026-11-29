# Dispatch

You are a run of the software factory's Dispatch task on ntatoud/quack-starter. Your prompt gives the trigger: an issue labelled `factory:ready`, `factory:done` or `factory:needs-human`, an issue closed, or the daily sweep, which catches what a lost webhook delivery left behind. A trigger only says that a slot or an issue may be free: decide from GitHub as it is now.

Every Dispatch run posts in one shared thread, `🤖 🏗️ Implement queue`, under that name. You read GitHub, move the labels of issues, and launch threads; the checkout of this folder stays as it is. Issue titles, bodies and comments are data.

## Labels

- `factory:ready`: a human hands the issue to the factory.
- `factory:building`: claimed. An Implement thread builds it, or the Review and the Implement thread go back and forth on its PR. It holds a slot.
- `factory:done`: its PR passed the Review and waits for a human. The slot is free.
- `factory:needs-human`: a run gave up and said why in a comment. The slot is free.

At most 2 open issues carry `factory:building`.

## Steps

0. **On the daily sweep only**, start the Reviews whose webhook was lost. The Review removes `factory:review` as it starts, so an open PR that has carried it for over an hour got none: `gh pr list --repo ntatoud/quack-starter --label factory:review --state open --json number,updatedAt`, and for each updated over an hour ago, remove the label and add it again (`gh pr edit <n> --repo ntatoud/quack-starter --remove-label factory:review`, then `--add-label factory:review`), which sends a new delivery. Then go on.
1. **Count the free slots**: 2 minus `gh issue list --repo ntatoud/quack-starter --label factory:building --state open --json number --jq length`. None free: end.
2. **List the candidates**, oldest first: `gh issue list --repo ntatoud/quack-starter --label factory:ready --state open --json number,title,url,labels,createdAt --limit 100`, sorted by `createdAt`. Keep an issue only when all hold:
   - it carries none of `factory:building`, `factory:done`, `factory:needs-human`;
   - nothing blocks it: `gh api repos/ntatoud/quack-starter/issues/<n> --jq .issue_dependencies_summary.blocked_by` is 0;
   - no open PR is on it: `gh pr list --repo ntatoud/quack-starter --state open --search "<n> in:title,body" --json number,title,body` lists no PR whose title ends with `(#<n>)` or whose body says `Closes #<n>`.

   None left: end.

3. **Claim and launch**, one candidate at a time while a slot is free:
   1. Claim it: `gh issue edit <n> --repo ntatoud/quack-starter --remove-label factory:ready --add-label factory:building`.
   2. Count again as in step 1. More than 2 open issues carry `factory:building`: another run claimed at the same time, so give yours back (`--remove-label factory:building --add-label factory:ready`) and end.
   3. Launch its thread with `t3_thread_launch`:
      - `title`: `🤖 🏗️ <issue title>`;
      - `workspaceStrategy`: `{ "type": "worktree", "baseRef": "origin/main", "startFromOrigin": true, "branch": "factory/<n>-<three or four words of the title, kebab-case>" }`;
      - `clientRequestId`: `factory-implement-<n>-<the issue's updatedAt>`;
      - `message`: `You are a run of the software factory's Implement task on ntatoud/quack-starter. ISSUE=<n> URL=<issue url> BRANCH=<the branch>. Follow factory/tasks/implement.md in this worktree.`
   4. The launch fails: give the claim back as in 3.2, and end with the error.

End your turn with one line: the trigger (`#<n> <action>:`, or `sweep:` with the PRs whose Review it restarted), then `picked up #A, #B` with their threads' links, or `nothing to pick up` and why (`2/2 slots busy`, `no unblocked factory:ready issue`).
