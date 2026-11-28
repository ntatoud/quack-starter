import { assert, it } from "@effect/vitest";
import { Email } from "@quack/contracts/identity/user";
import { ConfigProvider, Duration, Effect, Layer, Redacted } from "effect";
import { HttpServer } from "effect/http";
import { TestClock } from "effect/testing";

import { emailChangeModelWalks } from "#/modules/email-change/email-change-model.ts";
import { EmailChangeModule, PendingEmailOfLinks } from "#/modules/email-change/index.ts";
import { LinkTokens } from "#/modules/link-tokens/index.ts";
import { MailerMemory } from "#/modules/mail/index.ts";
import { Sessions, SessionsModule } from "#/modules/sessions/index.ts";
import {
  answerOf,
  aUser,
  aVisitor,
  knownPassword,
  mailedTokenOf,
  mailsTo,
  setStatus,
  signedIn,
  TestDatabase,
} from "#/modules/testing/index.ts";
import { TransactionPostgres } from "#/modules/transaction/index.ts";
import { Users } from "#/modules/users/index.ts";

/** A fresh database and fresh counters, with the limits of `env` over those of an unset config. */
const withApi = (env: Record<string, string> = {}) =>
  Effect.provide(
    EmailChangeModule.pipe(
      Layer.provideMerge(SessionsModule),
      Layer.provide(PendingEmailOfLinks),
      Layer.provideMerge(Sessions.layer),
      // Visible, to issue a link of a Password Reset and to read the mails sent.
      Layer.provideMerge([Users.layer, LinkTokens.layer, TransactionPostgres, MailerMemory]),
      Layer.provideMerge(HttpServer.layerServices),
      Layer.provideMerge(TestDatabase),
      // Visible too: `LinkTokens.issue` reads `PUBLIC_URL` as the test calls it.
      Layer.provideMerge(
        ConfigProvider.layer(
          ConfigProvider.fromUnknown({ PUBLIC_URL: "https://quack.test/ignored", ...env }),
        ),
      ),
    ),
  );

const wrongPassword = Redacted.make("not the password of anyone");

/** An email no User of the test has: tests run shuffled, on databases of their own, but share no mails. */
const anEmail = () => Email.make(`${crypto.randomUUID()}@example.com`);

/** The email as typed, not normalized: the server must normalize it. */
const asTyped = (email: string) => email as Email;

const tokenOf = (email: string, nth = 1) => mailedTokenOf(email, "/confirm-email", nth);

/** A User of the test's own, with a client of their Session. */
const aSignedInUser = Effect.gen(function* () {
  const user = yield* aUser();

  return { user, client: yield* signedIn(user, ["sessions", "emailChange"]) };
});

type Client = Effect.Success<typeof aSignedInUser>["client"];

const requestChange = (client: Client, newEmail: Email, password = knownPassword) =>
  client.emailChange.requestEmailChange({ payload: { newEmail, password } });

const confirmChange = (client: Client, token: string) =>
  client.emailChange.confirmEmailChange({ payload: { token } });

const emailOf = (client: Client) => Effect.map(client.sessions.me(), (me) => me.email);

const pendingEmailOf = (client: Client) =>
  Effect.map(client.sessions.me(), (me) => me.pendingEmail);

const signIn = (client: Client, email: Email) =>
  client.sessions.signIn({ payload: { email, password: knownPassword } });

it.effect("refuses a wrong current password, and mails nothing", () =>
  Effect.gen(function* () {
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
    Effect.gen(function* () {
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
  Effect.gen(function* () {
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
  Effect.gen(function* () {
    const { user, client } = yield* aSignedInUser;
    const newEmail = anEmail();

    yield* requestChange(client, newEmail);

    const [confirmation] = yield* mailsTo(newEmail, 1);
    const [notice] = yield* mailsTo(user.email, 1);
    assert.match(confirmation?.html ?? "", /https:\/\/quack\.test\/confirm-email\?token=/);
    assert.match(confirmation?.text ?? "", /lasts 24 hours/);
    assert.notMatch(notice?.text ?? "", /confirm-email/);
    assert.include(notice?.text ?? "", `${newEmail.at(0)}***@example.com`);
  }).pipe(withApi()),
);

it.effect("keeps every Session of the User open, and confirms with no Session", () =>
  Effect.gen(function* () {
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

it.effect("uses a link once: a second confirm fails with ExpiredLink", () =>
  Effect.gen(function* () {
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
  Effect.gen(function* () {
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
  Effect.gen(function* () {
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
  Effect.gen(function* () {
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
  Effect.gen(function* () {
    const other = yield* aUser();
    const { user, client } = yield* aSignedInUser;

    const taken = yield* requestChange(client, other.email).pipe(Effect.flip);
    const own = yield* requestChange(client, user.email).pipe(Effect.flip);

    assert.deepStrictEqual([taken._tag, own._tag], ["EmailAlreadyTaken", "EmailAlreadyTaken"]);
  }).pipe(withApi()),
);

it.effect("fails the confirm when another User has taken the new email meanwhile", () =>
  Effect.gen(function* () {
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
  Effect.gen(function* () {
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
  Effect.gen(function* () {
    const { user, client } = yield* aSignedInUser;
    const links = yield* LinkTokens;
    const resetUrl = yield* links.issue(user.id, "password_reset", "/reset-password");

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
    Effect.gen(function* () {
      const visitor = yield* aVisitor(["emailChange"]);

      const request = yield* visitor.emailChange
        .requestEmailChange({ payload: { newEmail: anEmail(), password: knownPassword } })
        .pipe(Effect.flip);

      const cancel = yield* visitor.emailChange.cancelEmailChange().pipe(Effect.flip);

      assert.deepStrictEqual([request._tag, cancel._tag], ["Unauthenticated", "Unauthenticated"]);
    }).pipe(withApi()),
);

it.effect("refuses an Email Change past EMAIL_CHANGES_PER_USER, wrong passwords included", () =>
  Effect.gen(function* () {
    const { client } = yield* aSignedInUser;
    const newEmail = anEmail();
    yield* requestChange(client, newEmail, wrongPassword).pipe(Effect.flip);
    yield* requestChange(client, newEmail);

    const error = yield* requestChange(client, newEmail).pipe(Effect.flip);

    assert.strictEqual(error._tag, "TooManyAttempts");
  }).pipe(withApi({ EMAIL_CHANGES_PER_USER: "2" })),
);

const modelLimits = {
  SIGN_IN_FAILURES_PER_EMAIL: "1000",
  SIGN_IN_FAILURES_PER_IP: "1000",
  EMAIL_CHANGES_PER_USER: "1000",
};

it.effect(
  "answers every transition of the Email Change model as the model does",
  () =>
    Effect.gen(function* () {
      for (const walk of emailChangeModelWalks) {
        const { user, client } = yield* aSignedInUser;
        const other = yield* aUser();

        let emails: ReadonlyArray<Email> = [user.email];
        let newEmails: ReadonlyArray<Email> = [];
        let links: ReadonlyArray<string> = [];
        const taken: Array<string> = [];

        const request = Effect.gen(function* () {
          const newEmail = anEmail();
          yield* requestChange(client, newEmail);
          newEmails = [...newEmails, newEmail];
          links = [...links, yield* tokenOf(newEmail)];
        });

        const confirm = Effect.gen(function* () {
          yield* confirmChange(client, links.at(-1) ?? "");
          emails = [...emails, newEmails.at(-1) ?? other.email];
        });

        const steps = {
          request: () => answerOf(request),
          requestWithWrongPassword: () => answerOf(requestChange(client, anEmail(), wrongPassword)),
          requestTakenEmail: () => answerOf(requestChange(client, other.email)),
          cancel: () => answerOf(client.emailChange.cancelEmailChange()),
          confirm: () => answerOf(confirm),
          confirmReplacedLink: () => answerOf(confirmChange(client, links.at(-2) ?? "")),
          takeNewEmail: () => answerOf(aUser({ email: newEmails.at(-1) ?? other.email })),
          waitADay: () => answerOf(TestClock.adjust("24 hours")),
          signIn: () => answerOf(signIn(client, emails.at(-1) ?? other.email)),
          signInWithFormerEmail: () => answerOf(signIn(client, emails.at(-2) ?? other.email)),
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
              pendingEmail: state.value === "pending" ? newEmails.at(-1) : null,
            },
            taken.join(" → "),
          );
        }
      }
    }).pipe(withApi(modelLimits)),
  // Past the default 5 seconds: an argon2 hash or more for most steps.
  60_000,
);
