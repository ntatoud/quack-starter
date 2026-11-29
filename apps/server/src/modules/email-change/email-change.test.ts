import { assert, it } from "@effect/vitest";
import { Email } from "@quack/contracts/identity/user";
import { Duration, Effect, Redacted } from "effect";
import { SecureRandom } from "effect/crypto";
import type { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";

import { emailChangeModelWalks } from "#/modules/email-change/email-change-model.ts";
import { LinkTokens } from "#/modules/link-tokens/index.ts";
import type { SentMails } from "#/modules/mail/index.ts";
import {
  aUser,
  aVisitor,
  answerOf,
  knownPassword,
  mailedTokenOf,
  mailsTo,
  setStatus,
  signedIn,
  testApi,
} from "#/modules/testing/index.ts";
import type { WithTestApi } from "#/modules/testing/index.ts";

/** A fresh database and fresh counters, with the limits of `env` over those of an unset config. */
function withApi(env: Readonly<Record<string, string>> = {}): WithTestApi {
  return Effect.provide(testApi({ env: { PUBLIC_URL: "https://quack.test/ignored", ...env } }));
}

const wrongPassword = Redacted.make("not the password of anyone");

/** An email no User of the test has: tests run shuffled, on databases of their own, but share no mails. */
function anEmail(): Email {
  return Email.make(`${SecureRandom.uuidV4Unsafe()}@example.com`);
}

function tokenOf(email: string, nth = 1): Effect.Effect<string, never, SentMails> {
  return mailedTokenOf(email, "/confirm-email", nth);
}

/** A User of the test's own, with a client of their Session. */
const aSignedInUser = Effect.gen(function* aSignedInUser() {
  const user = yield* aUser();

  return { client: yield* signedIn(user, ["sessions", "emailChange"]), user };
});

type Client = Effect.Success<typeof aSignedInUser>["client"];

type SessionsCallError = Effect.Error<ReturnType<Client["sessions"]["me"]>>;

function requestChange(
  client: Client,
  newEmail: Email,
  password = knownPassword,
): ReturnType<Client["emailChange"]["requestEmailChange"]> {
  return client.emailChange.requestEmailChange({ payload: { newEmail, password } });
}

function confirmChange(
  client: Client,
  token: string,
): ReturnType<Client["emailChange"]["confirmEmailChange"]> {
  return client.emailChange.confirmEmailChange({ payload: { token } });
}

function emailOf(client: Client): Effect.Effect<Email, SessionsCallError> {
  return Effect.map(client.sessions.me(), (me) => me.email);
}

function pendingEmailOf(client: Client): Effect.Effect<Email | null, SessionsCallError> {
  return Effect.map(client.sessions.me(), (me) => me.pendingEmail);
}

function signIn(client: Client, email: Email): ReturnType<Client["sessions"]["signIn"]> {
  return client.sessions.signIn({ payload: { email, password: knownPassword } });
}

/** The email a state of the model awaits the confirmation of, as `me` answers it. */
function pendingIn(value: string, newEmail: Email | undefined): Email | null | undefined {
  if (value !== "pending") return null;

  return newEmail;
}

/** The email as typed, not normalized: the server must normalize it. */
function asTyped(email: string): Email {
  return Email.make(email);
}

it.effect("refuses a wrong current password, and mails nothing", () =>
  Effect.gen(function* refusesWrongCurrentPassword() {
    const { user, client } = yield* aSignedInUser;
    const newEmail = anEmail();

    const error = yield* requestChange(client, newEmail, wrongPassword).pipe(Effect.flip);

    assert.strictEqual(error._tag, "WrongPassword");
    assert.isNull(yield* pendingEmailOf(client));
    assert.lengthOf(yield* mailsTo(newEmail, 0), 0);
    assert.lengthOf(yield* mailsTo(user.email, 0), 0);
  }).pipe(withApi()),
);

// `Authentication` reads the User before the request does: a suspended User asks for nothing.
it.effect(
  "refuses the Email Change of a User suspended since they signed in, and mails nothing",
  () =>
    Effect.gen(function* refusesEmailChangeUser() {
      const { user, client } = yield* aSignedInUser;
      const newEmail = anEmail();
      yield* setStatus(user.id, "suspended");

      const error = yield* requestChange(client, newEmail).pipe(Effect.flip);

      assert.strictEqual(error._tag, "Unauthenticated");
      assert.lengthOf(yield* mailsTo(newEmail, 0), 0);
      assert.lengthOf(yield* mailsTo(user.email, 0), 0);
    }).pipe(withApi()),
);

it.effect("keeps the email until the link is opened, then changes it", () =>
  Effect.gen(function* keepsEmailUntilLink() {
    const { user, client } = yield* aSignedInUser;
    const newEmail = anEmail();

    yield* requestChange(client, asTyped(` ${newEmail.toUpperCase()} `));

    assert.strictEqual(yield* emailOf(client), user.email);
    assert.strictEqual(yield* pendingEmailOf(client), newEmail);
    yield* signIn(client, user.email);

    yield* confirmChange(client, yield* tokenOf(newEmail));

    assert.strictEqual(yield* emailOf(client), newEmail);
    assert.isNull(yield* pendingEmailOf(client));
    yield* signIn(client, newEmail);
    const former = yield* signIn(client, user.email).pipe(Effect.flip);
    assert.strictEqual(former._tag, "InvalidCredentials");
  }).pipe(withApi()),
);

it.effect("mails the link to the new email, and a notice to the old one", () =>
  Effect.gen(function* mailsLinkNewEmail() {
    const { user, client } = yield* aSignedInUser;
    const newEmail = anEmail();

    yield* requestChange(client, newEmail);

    const [confirmation] = yield* mailsTo(newEmail, 1);
    const [notice] = yield* mailsTo(user.email, 1);
    assert.match(confirmation?.html ?? "", /https:\/\/quack\.test\/confirm-email\?token=/u);
    assert.match(confirmation?.text ?? "", /lasts 24 hours/u);
    assert.notMatch(notice?.text ?? "", /confirm-email/u);
    assert.include(notice?.text ?? "", `${newEmail.at(0)}***@example.com`);
  }).pipe(withApi()),
);

it.effect("keeps every Session of the User open, and confirms with no Session", () =>
  Effect.gen(function* keepsEverySessionUser() {
    const { user, client: laptop } = yield* aSignedInUser;
    const phone = yield* signedIn(user, ["sessions", "emailChange"]);
    const elsewhere = yield* aVisitor(["sessions", "emailChange"]);
    const newEmail = anEmail();
    yield* requestChange(laptop, newEmail);

    // The token is the proof.
    yield* confirmChange(elsewhere, yield* tokenOf(newEmail));

    assert.strictEqual(yield* emailOf(laptop), newEmail);
    assert.strictEqual(yield* emailOf(phone), newEmail);
    assert.strictEqual((yield* Effect.flip(elsewhere.sessions.me()))._tag, "Unauthenticated");
  }).pipe(withApi()),
);

const modelLimits = {
  EMAIL_CHANGES_PER_USER: "1000",
  SIGN_IN_FAILURES_PER_EMAIL: "1000",
  SIGN_IN_FAILURES_PER_IP: "1000",
};

it.effect("uses a link once: a second confirm fails with ExpiredLink", () =>
  Effect.gen(function* usesLinkOnceSecond() {
    const { client } = yield* aSignedInUser;
    const newEmail = anEmail();
    yield* requestChange(client, newEmail);
    const token = yield* tokenOf(newEmail);

    yield* confirmChange(client, token);
    const again = yield* confirmChange(client, token).pipe(Effect.flip);

    assert.strictEqual(again._tag, "ExpiredLink");
  }).pipe(withApi()),
);

it.effect("refuses a link after 24 hours, and takes it one second before", () =>
  Effect.gen(function* refusesLinkAfter24() {
    const early = yield* aSignedInUser;
    const late = yield* aSignedInUser;
    const [earlyEmail, lateEmail] = [anEmail(), anEmail()];
    yield* requestChange(early.client, earlyEmail);
    yield* requestChange(late.client, lateEmail);

    yield* TestClock.adjust(Duration.subtract(Duration.hours(24), Duration.seconds(1)));
    yield* confirmChange(early.client, yield* tokenOf(earlyEmail));
    yield* TestClock.adjust("1 second");

    assert.isNull(yield* pendingEmailOf(late.client));

    const error = yield* confirmChange(late.client, yield* tokenOf(lateEmail)).pipe(Effect.flip);

    assert.strictEqual(error._tag, "ExpiredLink");
    assert.strictEqual(yield* emailOf(late.client), late.user.email);
  }).pipe(withApi()),
);

it.effect("invalidates the earlier link when the User asks again", () =>
  Effect.gen(function* invalidatesEarlierLinkWhen() {
    const { client } = yield* aSignedInUser;
    const [first, second] = [anEmail(), anEmail()];
    yield* requestChange(client, first);
    const firstToken = yield* tokenOf(first);

    yield* requestChange(client, second);

    assert.strictEqual(yield* pendingEmailOf(client), second);
    const refused = yield* confirmChange(client, firstToken).pipe(Effect.flip);
    assert.strictEqual(refused._tag, "ExpiredLink");
    yield* confirmChange(client, yield* tokenOf(second));
    assert.strictEqual(yield* emailOf(client), second);
  }).pipe(withApi()),
);

it.effect("cancels: the link stops working, and no email is pending", () =>
  Effect.gen(function* cancelsLinkStopsWorking() {
    const { user, client } = yield* aSignedInUser;
    const newEmail = anEmail();
    yield* requestChange(client, newEmail);

    yield* client.emailChange.cancelEmailChange();

    assert.isNull(yield* pendingEmailOf(client));

    const error = yield* confirmChange(client, yield* tokenOf(newEmail)).pipe(Effect.flip);

    assert.strictEqual(error._tag, "ExpiredLink");
    assert.strictEqual(yield* emailOf(client), user.email);
  }).pipe(withApi()),
);

it.effect("refuses an email another User has, or the User's own, when asked", () =>
  Effect.gen(function* refusesEmailAnotherUser() {
    const other = yield* aUser();
    const { user, client } = yield* aSignedInUser;

    const taken = yield* requestChange(client, other.email).pipe(Effect.flip);
    const own = yield* requestChange(client, user.email).pipe(Effect.flip);

    assert.deepStrictEqual([taken._tag, own._tag], ["EmailAlreadyTaken", "EmailAlreadyTaken"]);
  }).pipe(withApi()),
);

it.effect("fails the confirm when another User has taken the new email meanwhile", () =>
  Effect.gen(function* failsConfirmWhenAnother() {
    const { user, client } = yield* aSignedInUser;
    const newEmail = anEmail();
    yield* requestChange(client, newEmail);
    const token = yield* tokenOf(newEmail);
    yield* aUser({ email: newEmail });

    const error = yield* confirmChange(client, token).pipe(Effect.flip);

    assert.strictEqual(error._tag, "EmailAlreadyTaken");
    assert.strictEqual(yield* emailOf(client), user.email);
    const again = yield* confirmChange(client, token).pipe(Effect.flip);
    assert.strictEqual(again._tag, "ExpiredLink");
  }).pipe(withApi()),
);

it.effect("fails with ExpiredLink for a User suspended since they asked", () =>
  Effect.gen(function* failsExpiredLinkUserSuspended() {
    const { user, client } = yield* aSignedInUser;
    const newEmail = anEmail();
    yield* requestChange(client, newEmail);
    const token = yield* tokenOf(newEmail);
    yield* setStatus(user.id, "suspended");

    const error = yield* confirmChange(yield* aVisitor(["emailChange"]), token).pipe(Effect.flip);

    assert.strictEqual(error._tag, "ExpiredLink");
    yield* setStatus(user.id, "active");
    assert.strictEqual(yield* emailOf(client), user.email);
  }).pipe(withApi()),
);

it.effect("fails with ExpiredLink for a token it never gave, or one of a Password Reset", () =>
  Effect.gen(function* failsExpiredLinkTokenNever() {
    const { user, client } = yield* aSignedInUser;
    const links = yield* LinkTokens;
    const resetUrl = yield* links.issue(user.id, { purpose: "password_reset" }, "/reset-password");

    const unknown = yield* confirmChange(client, "not-a-token").pipe(Effect.flip);

    const reset = yield* confirmChange(
      client,
      new URL(resetUrl).searchParams.get("token") ?? "",
    ).pipe(Effect.flip);

    assert.deepStrictEqual([unknown._tag, reset._tag], ["ExpiredLink", "ExpiredLink"]);
  }).pipe(withApi()),
);

it.effect(
  "fails requestEmailChange and cancelEmailChange with Unauthenticated without a Session",
  () =>
    Effect.gen(function* failsRequestEmailChangeCancelEmailChangeUnauthenticated() {
      const visitor = yield* aVisitor(["emailChange"]);

      const request = yield* visitor.emailChange
        .requestEmailChange({ payload: { newEmail: anEmail(), password: knownPassword } })
        .pipe(Effect.flip);

      const cancel = yield* visitor.emailChange.cancelEmailChange().pipe(Effect.flip);

      assert.deepStrictEqual([request._tag, cancel._tag], ["Unauthenticated", "Unauthenticated"]);
    }).pipe(withApi()),
);

it.effect("refuses an Email Change past EMAIL_CHANGES_PER_USER, wrong passwords included", () =>
  Effect.gen(function* refusesEmailChangePast() {
    const { client } = yield* aSignedInUser;
    const newEmail = anEmail();
    yield* requestChange(client, newEmail, wrongPassword).pipe(Effect.flip);
    yield* requestChange(client, newEmail);

    const error = yield* requestChange(client, newEmail).pipe(Effect.flip);

    assert.strictEqual(error._tag, "TooManyAttempts");
  }).pipe(withApi({ EMAIL_CHANGES_PER_USER: "2" })),
);

it.effect(
  "answers every transition of the Email Change model as the model does",
  () =>
    Effect.gen(function* answersEveryTransitionEmail() {
      for (const walk of emailChangeModelWalks) {
        const { user, client } = yield* aSignedInUser;
        const other = yield* aUser();

        let emails: readonly Email[] = [user.email];
        let newEmails: readonly Email[] = [];
        let links: readonly string[] = [];
        const taken: string[] = [];

        const request = Effect.gen(function* request() {
          const newEmail = anEmail();
          yield* requestChange(client, newEmail);
          newEmails = [...newEmails, newEmail];
          links = [...links, yield* tokenOf(newEmail)];
        });

        const confirm = Effect.gen(function* confirm() {
          yield* confirmChange(client, links.at(-1) ?? "");
          emails = [...emails, newEmails.at(-1) ?? other.email];
        });

        const steps = {
          cancel: (): Effect.Effect<string> => answerOf(client.emailChange.cancelEmailChange()),
          confirm: (): Effect.Effect<string> => answerOf(confirm),
          confirmReplacedLink: (): Effect.Effect<string> =>
            answerOf(confirmChange(client, links.at(-2) ?? "")),
          request: (): Effect.Effect<string, never, SentMails> => answerOf(request),
          requestTakenEmail: (): Effect.Effect<string> =>
            answerOf(requestChange(client, other.email)),
          requestWithWrongPassword: (): Effect.Effect<string> =>
            answerOf(requestChange(client, anEmail(), wrongPassword)),
          signIn: (): Effect.Effect<string> =>
            answerOf(signIn(client, emails.at(-1) ?? other.email)),
          signInWithFormerEmail: (): Effect.Effect<string> =>
            answerOf(signIn(client, emails.at(-2) ?? other.email)),
          takeNewEmail: (): Effect.Effect<string, never, SqlClient.SqlClient> =>
            answerOf(aUser({ email: newEmails.at(-1) ?? other.email })),
          waitADay: (): Effect.Effect<string> => answerOf(TestClock.adjust("24 hours")),
        };

        for (const { event, state } of walk) {
          taken.push(event.type);
          const answer = yield* steps[event.type]();

          assert.deepStrictEqual(
            {
              answer,
              email: yield* emailOf(client),
              pendingEmail: yield* pendingEmailOf(client),
            },
            {
              answer: state.context.answer,
              email: emails.at(-1),
              pendingEmail: pendingIn(state.value, newEmails.at(-1)),
            },
            taken.join(" → "),
          );
        }
      }
    }).pipe(withApi(modelLimits)),
  // Past the default 5 seconds: an argon2 hash or more for most steps.
  60_000,
);
