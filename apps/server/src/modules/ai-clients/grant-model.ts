import { setup, types } from "xstate/fsm";
import { getAdjacencyMap } from "xstate/graph";

import { coveringWalks, takesEvent } from "#/modules/testing/index.ts";

/** What the AI Client got for the last event: tokens or a refusal. */
type Answer = "ok" | "refused" | null;

/** It holds a refresh token it already traded, of an earlier approval: presenting it again finds nothing. */
const holdsOldTradedToken = {
  schemas: { context: types<{ readonly holdsTradedToken: boolean }>() },
};

/**
 * The Grant of a User to one AI Client, as the AI Client and the User see it (`docs/ai-clients.md`): which of its
 * tokens open `/api/mcp`, and whether the User's settings list it. A model to walk against the `Api`, not code the
 * server runs.
 *
 * What it leaves out: one AI Client and one User at a time, every request asking for the same Permissions, no
 * step-up, no two refreshes at once (a compare-and-set decides those: `ai-clients.test.ts` races two), no access token outliving its
 * hour, and time passing only as the Grant's 30 days.
 */
const grantModel = setup({
  schemas: {
    // The answer is what the last event got, not state. An FSM has no state input to carry it, so it is context,
    // and the walks' key leaves it out.
    context: types<{ readonly answer: Answer }>(),
    events: {
      /** The User approves the AI Client, which exchanges the code for tokens. */
      approve: types<undefined>(),
      /** The Grant's 30 days pass. */
      expire: types<undefined>(),
      refresh: types<undefined>(),
      /** The AI Client presents the refresh token it last traded. */
      replay: types<undefined>(),
      /** The User revokes the Grant in their settings. */
      revoke: types<undefined>(),
    },
  },
  // Once one state declares its context, a transition may target only the states declared here.
  states: { ended: holdsOldTradedToken, granted: holdsOldTradedToken, new: {}, refreshed: {} },
}).createFSM({
  context: { answer: null },
  initial: "new",
  states: {
    /** The Grant is revoked or expired: its tokens open nothing. */
    ended: {
      on: {
        approve: { context: { answer: "ok" }, target: "granted" },
        refresh: { context: { answer: "refused" }, target: "ended" },
        replay: { context: { answer: "refused" }, target: "ended" },
      },
    },
    /** Its tokens are live, and it traded none of this approval's. */
    granted: {
      on: {
        approve: { context: { answer: "ok" }, target: "granted" },
        expire: { context: { answer: "ok" }, target: "ended" },
        refresh: { context: { answer: "ok" }, target: "refreshed" },
        replay: { context: { answer: "refused" }, target: "granted" },
        revoke: { context: { answer: "ok" }, target: "ended" },
      },
    },
    /** Never approved: the AI Client holds no token. */
    new: {
      on: { approve: { context: { answer: "ok", holdsTradedToken: false }, target: "granted" } },
    },
    /** Its tokens are live, and it traded one of this approval's: presenting it again shows a thief. */
    refreshed: {
      on: {
        // The Grant's earlier tokens are revoked: the one traded is unknown from then on.
        approve: { context: { answer: "ok", holdsTradedToken: true }, target: "granted" },
        expire: { context: { answer: "ok", holdsTradedToken: true }, target: "ended" },
        refresh: { context: { answer: "ok" }, target: "refreshed" },
        replay: { context: { answer: "refused", holdsTradedToken: true }, target: "ended" },
        revoke: { context: { answer: "ok", holdsTradedToken: true }, target: "ended" },
      },
    },
  },
});

type GrantModelState = Readonly<typeof grantModel.initialState>;

type GrantModelEvent = Readonly<Parameters<typeof grantModel.transition>[1]>;

// An FSM patches context and never drops a key on leaving a state: the key reads only what the state declares.
function keyOf(snapshot: GrantModelState): string {
  if (snapshot.value !== "granted" && snapshot.value !== "ended") return snapshot.value;

  return `${snapshot.value} ${String(snapshot.context.holdsTradedToken)}`;
}

/** The AI Client presents a traded token only when it holds one. */
function canSend(snapshot: GrantModelState, event: GrantModelEvent): boolean {
  return (
    takesEvent(grantModel, snapshot, event) &&
    (event.type !== "replay" ||
      snapshot.value === "refreshed" ||
      (snapshot.value !== "new" && snapshot.context.holdsTradedToken))
  );
}

/** The Grant holds: the settings list it, and the AI Client's last access token opens `/api/mcp`. */
export function isLive({ value }: { readonly value: string }): boolean {
  return value === "granted" || value === "refreshed";
}

export const grantModelWalks = coveringWalks(
  getAdjacencyMap(grantModel, {
    events: [
      { type: "approve" },
      { type: "refresh" },
      { type: "replay" },
      { type: "revoke" },
      { type: "expire" },
    ],
    filterEvents: canSend,
    serializeState: keyOf,
  }),
  grantModel.initialState,
  keyOf,
);
