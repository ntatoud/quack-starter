import { setup, types } from "xstate/fsm";
import { getAdjacencyMap } from "xstate/graph";

import { coveringWalks, takesEvent } from "#/modules/testing/index.ts";

/** What the User got for the last event. */
type Answer = "ok" | "refused" | "mailed" | "notMailed" | "Unauthenticated" | null;

/** The last Password Reset link mailed to the User: none yet, one that still sets a password, or a spent one. */
type Link = "none" | "live" | "dead";

/**
 * One User in one browser (`docs/identity.md`, `docs/password-reset.md`): whether the browser's Session lets them
 * in, as an Admin suspends them and lets them back in, and as they reset or change their password. A model to walk against
 * the `Api`, not code the server runs.
 *
 * What it leaves out: one browser at a time, a Session's 30 days and its extension, forged links and unknown emails
 * (other tests have them), and the attempt limits, raised out of reach. Time passes only as a link's hour.
 */
const sessionModel = setup({
  schemas: {
    context: types<{
      readonly link: Link;
      /** The User holds a link a later one replaced: it sets nothing. */
      readonly holdsReplacedLink: boolean;
      /** The User reset or changed their password once at least: the former one signs no one in. */
      readonly hasFormerPassword: boolean;
      // What the last event got, not state. An FSM has no state input to carry it, so it is context, and the
      // walks' key leaves it out.
      readonly answer: Answer;
    }>(),
    events: {
      /** From the browser, proven with the current password. */
      changePassword: types<undefined>(),
      /** With the link the last one replaced. */
      confirmReplacedLink: types<undefined>(),
      /** With the last link mailed. */
      confirmReset: types<undefined>(),
      reactivate: types<undefined>(),
      requestReset: types<undefined>(),
      signIn: types<undefined>(),
      signInWithFormerPassword: types<undefined>(),
      signOut: types<undefined>(),
      suspend: types<undefined>(),
      /** The link's hour passes, far within a Session's. */
      waitAnHour: types<undefined>(),
    },
  },
}).createFSM({
  context: { answer: null, hasFormerPassword: false, holdsReplacedLink: false, link: "none" },
  initial: "signedOut",
  states: {
    signedIn: {
      on: {
        // Ends the other Sessions of the User, and keeps the browser's.
        changePassword: { context: { answer: "ok", hasFormerPassword: true }, target: "signedIn" },
        confirmReplacedLink: { context: { answer: "refused" }, target: "signedIn" },
        // A new password ends every Session of the User.
        confirmReset: ({ context }) => {
          if (context.link !== "live")
            return { context: { answer: "refused" }, target: "signedIn" };

          return {
            context: { answer: "ok", hasFormerPassword: true, link: "dead" },
            target: "signedOut",
          };
        },
        requestReset: ({ context }) => ({
          context: { answer: "mailed", holdsReplacedLink: context.link !== "none", link: "live" },
          target: "signedIn",
        }),
        signIn: { context: { answer: "ok" }, target: "signedIn" },
        signInWithFormerPassword: { context: { answer: "refused" }, target: "signedIn" },
        signOut: { context: { answer: "ok" }, target: "signedOut" },
        // The Session ends at its next request.
        suspend: { context: { answer: "ok" }, target: "suspended" },
        waitAnHour: { context: { answer: "ok", link: "dead" }, target: "signedIn" },
      },
    },
    signedOut: {
      on: {
        changePassword: { context: { answer: "Unauthenticated" }, target: "signedOut" },
        confirmReplacedLink: { context: { answer: "refused" }, target: "signedOut" },
        confirmReset: ({ context }) => {
          if (context.link !== "live")
            return { context: { answer: "refused" }, target: "signedOut" };

          return {
            context: { answer: "ok", hasFormerPassword: true, link: "dead" },
            target: "signedOut",
          };
        },
        // Asking again makes the earlier link useless.
        requestReset: ({ context }) => ({
          context: { answer: "mailed", holdsReplacedLink: context.link !== "none", link: "live" },
          target: "signedOut",
        }),
        signIn: { context: { answer: "ok" }, target: "signedIn" },
        signInWithFormerPassword: { context: { answer: "refused" }, target: "signedOut" },
        suspend: { context: { answer: "ok" }, target: "suspended" },
        waitAnHour: { context: { answer: "ok", link: "dead" }, target: "signedOut" },
      },
    },
    suspended: {
      on: {
        changePassword: { context: { answer: "Unauthenticated" }, target: "suspended" },
        confirmReplacedLink: { context: { answer: "refused" }, target: "suspended" },
        // Refused as a stranger's, and spent all the same.
        confirmReset: { context: { answer: "refused", link: "dead" }, target: "suspended" },
        reactivate: { context: { answer: "ok" }, target: "signedOut" },
        requestReset: { context: { answer: "notMailed" }, target: "suspended" },
        signIn: { context: { answer: "refused" }, target: "suspended" },
        signInWithFormerPassword: { context: { answer: "refused" }, target: "suspended" },
        waitAnHour: { context: { answer: "ok", link: "dead" }, target: "suspended" },
      },
    },
  },
});

type SessionModelState = Readonly<typeof sessionModel.initialState>;

type SessionModelEvent = Readonly<Parameters<typeof sessionModel.transition>[1]>;

function keyOf({ value, context: { answer: _answer, ...context } }: SessionModelState): string {
  return JSON.stringify([value, context]);
}

/**
 * The User presents only a link or a password they hold, and an hour passes only while a link is live: otherwise it
 * changes nothing the model tells apart.
 */
function holds({ context }: SessionModelState, { type }: SessionModelEvent): boolean {
  const held: Record<SessionModelEvent["type"], boolean> = {
    changePassword: true,
    confirmReplacedLink: context.holdsReplacedLink,
    confirmReset: context.link !== "none",
    reactivate: true,
    requestReset: true,
    signIn: true,
    signInWithFormerPassword: context.hasFormerPassword,
    signOut: true,
    suspend: true,
    waitAnHour: context.link === "live",
  };

  return held[type];
}

function canSend(snapshot: SessionModelState, event: SessionModelEvent): boolean {
  return takesEvent(sessionModel, snapshot, event) && holds(snapshot, event);
}

export const sessionModelWalks = coveringWalks(
  getAdjacencyMap(sessionModel, {
    events: [
      { type: "signIn" },
      { type: "signInWithFormerPassword" },
      { type: "signOut" },
      { type: "suspend" },
      { type: "reactivate" },
      { type: "requestReset" },
      { type: "confirmReset" },
      { type: "confirmReplacedLink" },
      { type: "changePassword" },
      { type: "waitAnHour" },
    ],
    filterEvents: canSend,
    serializeState: keyOf,
  }),
  sessionModel.initialState,
  keyOf,
);
