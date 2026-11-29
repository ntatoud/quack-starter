import type { Permission } from "@quack/contracts/permission";
import { setup, types } from "xstate/fsm";

import { toggled } from "#/lib/toggled.ts";

interface Context {
  readonly ticked: ReadonlySet<Permission>;
}

interface Toggled {
  readonly context: Context;
}

// Shared by `asking` and `failed`: it changes the ticks only, with no target to hide from the table.
function toggle({
  context,
  event,
}: Readonly<{
  context: Context;
  event: { readonly permission: Permission; readonly on: boolean };
}>): Toggled {
  return { context: { ticked: toggled(context.ticked, event.permission, event.on) } };
}

/**
 * The Current User's answer to an AI Client: they tick its Permissions, then approve or deny, once; a failure lets them
 * answer again. Once the answer is sent, they leave for the AI Client. Approving nothing would give no Permission, so
 * it needs one ticked; denying always may.
 */
function createConsentMachine(ticked: ReadonlySet<Permission>) {
  return setup({
    schemas: {
      context: types<Context>(),
      events: {
        approve: types<undefined>(),
        deny: types<undefined>(),
        failed: types<undefined>(),
        succeeded: types<undefined>(),
        toggle: types<{ permission: Permission; on: boolean }>(),
      },
    },
  }).createFSM({
    context: { ticked },
    initial: "asking",
    states: {
      answering: {
        on: { failed: { target: "failed" }, succeeded: { target: "leaving" } },
      },
      asking: {
        on: {
          approve: ({ context }) => (context.ticked.size > 0 ? { target: "answering" } : undefined),
          deny: { target: "answering" },
          toggle,
        },
      },
      failed: {
        on: {
          approve: ({ context }) => (context.ticked.size > 0 ? { target: "answering" } : undefined),
          deny: { target: "answering" },
          toggle,
        },
      },
      leaving: {},
    },
  });
}

export type ConsentMachine = ReturnType<typeof createConsentMachine>;

export function consentMachine(ticked: ReadonlySet<Permission>): ConsentMachine {
  return createConsentMachine(ticked);
}
