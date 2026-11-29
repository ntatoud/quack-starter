import { grantablePermissions } from "@quack/contracts/grants/grant";
import type { Permission } from "@quack/contracts/permission";
import { setup, types } from "xstate/fsm";

import { toggled } from "#/lib/toggled.ts";

type Step = "editing" | "reviewing";

/** What confirming would change: `held` is what the Grant holds now. */
interface PermissionsChange {
  readonly added: readonly Permission[];
  readonly chosen: readonly Permission[];
  readonly removed: readonly Permission[];
}

function permissionsChange(
  held: readonly Permission[],
  ticked: ReadonlySet<Permission>,
): PermissionsChange {
  const chosen = grantablePermissions.filter((permission) => ticked.has(permission));

  return {
    added: chosen.filter((permission) => !held.includes(permission)),
    chosen,
    removed: held.filter((permission) => !ticked.has(permission)),
  };
}

/** Never none, which revoking covers, and never the same as before, which would change nothing. */
function canReview(held: readonly Permission[], ticked: ReadonlySet<Permission>): boolean {
  const { chosen, added, removed } = permissionsChange(held, ticked);

  return chosen.length > 0 && added.length + removed.length > 0;
}

/**
 * The dialog that edits the Permissions of a Grant: closed, then the User ticks them, then reviews the change before
 * confirming it. The request itself is the mutation's, not the machine's.
 */
const editGrantMachine = setup({
  schemas: {
    context: types<{ ticked: ReadonlySet<Permission> }>(),
    events: {
      back: types<undefined>(),
      close: types<undefined>(),
      open: types<{ held: readonly Permission[] }>(),
      review: types<{ held: readonly Permission[] }>(),
      toggle: types<{ permission: Permission; on: boolean }>(),
    },
  },
  // A target must be declared here. `closedOn` belongs to `closed`: the context of the other states has none, so
  // the transition out of it has to clear it, since a patch keeps every field it does not set.
  states: {
    // The step it closed on stays on screen while the dialog fades out.
    closed: { schemas: { context: types<{ closedOn: Step }>() } },
    editing: { schemas: { context: types<{ closedOn?: undefined }>() } },
    reviewing: { schemas: { context: types<{ closedOn?: undefined }>() } },
  },
}).createFSM({
  context: { closedOn: "editing", ticked: new Set() },
  initial: "closed",
  states: {
    closed: {
      on: {
        // Opens on what the Grant holds now, whatever was left unconfirmed before.
        open: ({ event }) => ({
          context: { closedOn: undefined, ticked: new Set(event.held) },
          target: "editing",
        }),
      },
    },
    editing: {
      on: {
        close: { context: { closedOn: "editing" }, target: "closed" },
        review: ({ context, event }) =>
          canReview(event.held, context.ticked) ? { target: "reviewing" } : undefined,
        toggle: ({ context, event }) => ({
          context: { ticked: toggled(context.ticked, event.permission, event.on) },
        }),
      },
    },
    reviewing: {
      on: {
        back: { target: "editing" },
        close: { context: { closedOn: "reviewing" }, target: "closed" },
      },
    },
  },
});

export { editGrantMachine, permissionsChange };

export type { PermissionsChange };
