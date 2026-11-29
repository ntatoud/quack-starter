import { setup, types } from "xstate/fsm";

// `which` belongs to the states of a dialog: the others have none, so the transitions out of a dialog clear it,
// since a patch keeps every field it does not set.
const noDialog = { schemas: { context: types<{ which?: undefined }>() } };

interface Asked {
  which: Confirmed;
}

/** The actions asked about in a dialog before they run. */
export type Confirmed = "promote" | "suspend" | "delete";

/**
 * The actions on a User, one at a time. A change made at once fails beside the buttons; one confirmed in a dialog
 * fails in it, which stays open until it succeeds.
 */
export const userActionsMachine = setup({
  schemas: {
    events: {
      apply: types<undefined>(),
      ask: types<Asked>(),
      confirm: types<undefined>(),
      dismiss: types<undefined>(),
      failed: types<undefined>(),
      succeeded: types<undefined>(),
    },
  },
  states: {
    asking: { schemas: { context: types<Asked>() } },
    changeFailed: noDialog,
    changing: noDialog,
    confirmFailed: { schemas: { context: types<Asked>() } },
    // Closing while the request runs would hide whether it succeeded: it takes no `dismiss`.
    confirming: { schemas: { context: types<Asked>() } },
    idle: noDialog,
  },
}).createFSM({
  context: {},
  initial: "idle",
  states: {
    asking: {
      on: {
        confirm: { target: "confirming" },
        dismiss: { context: { which: undefined }, target: "idle" },
      },
    },
    changeFailed: {
      on: {
        apply: { target: "changing" },
        ask: ({ event }) => ({ context: { which: event.which }, target: "asking" }),
      },
    },
    changing: {
      on: { failed: { target: "changeFailed" }, succeeded: { target: "idle" } },
    },
    confirmFailed: {
      on: {
        confirm: { target: "confirming" },
        dismiss: { context: { which: undefined }, target: "idle" },
      },
    },
    confirming: {
      on: {
        failed: { target: "confirmFailed" },
        succeeded: { context: { which: undefined }, target: "idle" },
      },
    },
    idle: {
      on: {
        apply: { target: "changing" },
        ask: ({ event }) => ({ context: { which: event.which }, target: "asking" }),
      },
    },
  },
});
