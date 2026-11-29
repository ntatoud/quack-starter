import { setup, types } from "xstate/fsm";
import { getAdjacencyMap } from "xstate/graph";

import { coveringWalks, takesEvent } from "#/modules/testing/index.ts";

/** What the User got for the last event: the tag of the error when the server names one the User sees. */
type Answer = "ok" | "refused" | "WrongPassword" | "EmailAlreadyTaken" | null;

interface Context {
  /** A link was mailed to the User once at least: they hold one to open. */
  readonly holdsLink: boolean;
  /** The User holds a link a later one replaced: it changes nothing. */
  readonly holdsReplacedLink: boolean;
  /** Another User signed up with the new email of the pending link, after it was mailed. */
  readonly newEmailTaken: boolean;
  /** A link changed the User's email once at least: the former one signs no one in. */
  readonly hasFormerEmail: boolean;
  // What the last event got, not state. An FSM has no state input to carry it, so it is context, and the walks'
  // key leaves it out.
  readonly answer: Answer;
}

/** Leaving `pending`: no new email is pending, so none is taken. */
const noLongerPending = { newEmailTaken: false } as const;

/**
 * One signed-in User changing their email (`docs/email-change.md`): whether an email is pending, which email signs
 * them in, as they ask, ask again, cancel, open a link, wait out its 24 hours, and as another User takes the new
 * email meanwhile. A model to walk against the `Api`, not code the server runs.
 *
 * What it leaves out: the Session, which stays open throughout since the password does not change, a suspended
 * User, forged links and links of a Password Reset (other tests have them), and the attempt limit, raised out of
 * reach. Time passes only as a link's 24 hours.
 */
const emailChangeModel = setup({
  schemas: {
    context: types<Context>(),
    events: {
      cancel: types<undefined>(),
      /** With the last link mailed. */
      confirm: types<undefined>(),
      /** With the link the last one replaced. */
      confirmReplacedLink: types<undefined>(),
      /** With the current password and an email no User has. */
      request: types<undefined>(),
      /** With the email of another User. */
      requestTakenEmail: types<undefined>(),
      requestWithWrongPassword: types<undefined>(),
      /** With the User's current email. */
      signIn: types<undefined>(),
      signInWithFormerEmail: types<undefined>(),
      /** Another User signs up with the pending new email. */
      takeNewEmail: types<undefined>(),
      /** The link's 24 hours pass, far within a Session's 30 days. */
      waitADay: types<undefined>(),
    },
  },
}).createFSM({
  context: {
    answer: null,
    hasFormerEmail: false,
    holdsLink: false,
    holdsReplacedLink: false,
    newEmailTaken: false,
  },
  initial: "idle",
  states: {
    /** No link works: `me` answers no pending email. */
    idle: {
      on: {
        cancel: { context: { answer: "ok" }, target: "idle" },
        confirm: { context: { answer: "refused" }, target: "idle" },
        confirmReplacedLink: { context: { answer: "refused" }, target: "idle" },
        request: ({ context }) => ({
          context: { answer: "ok", holdsLink: true, holdsReplacedLink: context.holdsLink },
          target: "pending",
        }),
        requestTakenEmail: { context: { answer: "EmailAlreadyTaken" }, target: "idle" },
        requestWithWrongPassword: { context: { answer: "WrongPassword" }, target: "idle" },
        signIn: { context: { answer: "ok" }, target: "idle" },
        signInWithFormerEmail: { context: { answer: "refused" }, target: "idle" },
      },
    },
    /** The last link works: `me` answers its new email as pending, and the User's email is still the former one. */
    pending: {
      on: {
        cancel: { context: { ...noLongerPending, answer: "ok" }, target: "idle" },
        // A refused link stays spent: the User asks again.
        confirm: ({ context }) => {
          if (context.newEmailTaken) {
            return { context: { ...noLongerPending, answer: "EmailAlreadyTaken" }, target: "idle" };
          }

          return {
            context: { ...noLongerPending, answer: "ok", hasFormerEmail: true },
            target: "idle",
          };
        },
        confirmReplacedLink: { context: { answer: "refused" }, target: "pending" },
        // Asking again makes the earlier link useless.
        request: {
          context: { answer: "ok", holdsReplacedLink: true, newEmailTaken: false },
          target: "pending",
        },
        requestTakenEmail: { context: { answer: "EmailAlreadyTaken" }, target: "pending" },
        // A refused request leaves the pending link as it was.
        requestWithWrongPassword: { context: { answer: "WrongPassword" }, target: "pending" },
        signIn: { context: { answer: "ok" }, target: "pending" },
        signInWithFormerEmail: { context: { answer: "refused" }, target: "pending" },
        takeNewEmail: { context: { answer: "ok", newEmailTaken: true }, target: "pending" },
        waitADay: { context: { ...noLongerPending, answer: "ok" }, target: "idle" },
      },
    },
  },
});

type EmailChangeModelState = Readonly<typeof emailChangeModel.initialState>;

type EmailChangeModelEvent = Readonly<Parameters<typeof emailChangeModel.transition>[1]>;

function keyOf({ value, context: { answer: _answer, ...context } }: EmailChangeModelState): string {
  return JSON.stringify([value, context]);
}

/**
 * The User presents only a link or an email they hold, and another User takes the new email only once, while it is
 * pending: otherwise it changes nothing the model tells apart.
 */
function holds(
  { value, context }: EmailChangeModelState,
  { type }: EmailChangeModelEvent,
): boolean {
  const held: Record<EmailChangeModelEvent["type"], boolean> = {
    cancel: true,
    confirm: context.holdsLink,
    confirmReplacedLink: context.holdsReplacedLink,
    request: true,
    requestTakenEmail: true,
    requestWithWrongPassword: true,
    signIn: true,
    signInWithFormerEmail: context.hasFormerEmail,
    takeNewEmail: value === "pending" && !context.newEmailTaken,
    waitADay: true,
  };

  return held[type];
}

function canSend(snapshot: EmailChangeModelState, event: EmailChangeModelEvent): boolean {
  return takesEvent(emailChangeModel, snapshot, event) && holds(snapshot, event);
}

export const emailChangeModelWalks = coveringWalks(
  getAdjacencyMap(emailChangeModel, {
    events: [
      { type: "request" },
      { type: "requestWithWrongPassword" },
      { type: "requestTakenEmail" },
      { type: "cancel" },
      { type: "confirm" },
      { type: "confirmReplacedLink" },
      { type: "takeNewEmail" },
      { type: "waitADay" },
      { type: "signIn" },
      { type: "signInWithFormerEmail" },
    ],
    filterEvents: canSend,
    serializeState: keyOf,
  }),
  emailChangeModel.initialState,
  keyOf,
);
