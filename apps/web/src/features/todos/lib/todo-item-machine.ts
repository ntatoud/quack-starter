import { setup, types } from "xstate/fsm";

// `failedTo` belongs to `failed`: the other states have none, so the transitions out of it clear it, since a patch
// keeps every field it does not set.
const notFailed = { schemas: { context: types<{ failedTo?: undefined }>() } };

/**
 * A todo's row, one request at a time: completing it or removing it, and the failure of the last one, which the next
 * request clears.
 */
export const todoItemMachine = setup({
  schemas: {
    events: {
      complete: types<undefined>(),
      failed: types<undefined>(),
      remove: types<undefined>(),
      succeeded: types<undefined>(),
    },
  },
  states: {
    completing: notFailed,
    failed: { schemas: { context: types<{ failedTo: "complete" | "remove" }>() } },
    idle: notFailed,
    removing: notFailed,
  },
}).createFSM({
  context: {},
  initial: "idle",
  states: {
    completing: {
      on: {
        failed: { context: { failedTo: "complete" }, target: "failed" },
        succeeded: { target: "idle" },
      },
    },
    failed: {
      on: {
        complete: { context: { failedTo: undefined }, target: "completing" },
        remove: { context: { failedTo: undefined }, target: "removing" },
      },
    },
    idle: {
      on: { complete: { target: "completing" }, remove: { target: "removing" } },
    },
    removing: {
      on: {
        failed: { context: { failedTo: "remove" }, target: "failed" },
        succeeded: { target: "idle" },
      },
    },
  },
});
