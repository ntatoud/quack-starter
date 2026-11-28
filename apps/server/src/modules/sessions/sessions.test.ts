import { createHash } from "node:crypto";

import { assert, it } from "@effect/vitest";
import { type Email, type Password, TimeZone } from "@quack/contracts/identity/user";
import {
  Clock,
  ConfigProvider,
  DateTime,
  Duration,
  Effect,
  Exit,
  Layer,
  Logger,
  Option,
  Redacted,
  References,
  Schema,
} from "effect";
import { HttpServer } from "effect/http";
import { TestClock } from "effect/testing";

import { PendingEmailOfLinks } from "#/modules/email-change/index.ts";
import { IdentityModule } from "#/modules/identity/index.ts";
import { LinkTokens } from "#/modules/link-tokens/index.ts";
import { MailerMemory } from "#/modules/mail/index.ts";
import { PasswordResetModule } from "#/modules/password-reset/index.ts";
import { sessionModelWalks } from "#/modules/sessions/session-model.ts";
import { Sessions, SessionsModule } from "#/modules/sessions/index.ts";
import {
  answerOf,
  aUser,
  mailedTokenOf,
  mailsTo,
  makeBrowser,
  setStatus,
  storedSessionsOf,
  TestDatabase,
} from "#/modules/testing/index.ts";
import { TransactionPostgres } from "#/modules/transaction/index.ts";
import { Users } from "#/modules/users/index.ts";

const sessionLifetime = Duration.days(30);

const sessionExtensionThreshold = Duration.days(15);

const maxAge = Duration.toSeconds(sessionLifetime);

const password = Redacted.make("correct horse battery staple");

/** The email as typed, not normalized: the server must normalize it. */
const asTyped = (email: string) => email as Email;

const assertCookieCleared = (setCookie: ReadonlyArray<string>) => {
  assert.lengthOf(setCookie, 1);
  assert.match(setCookie[0] ?? "", /^session=; .*Max-Age=0/);
};

// The Password Reset and identity endpoints too: a new password ends every Session.
const SessionsApi = (env: Record<string, string>) =>
  Layer.mergeAll(PasswordResetModule, IdentityModule).pipe(
    Layer.provideMerge(SessionsModule),
    Layer.provide(PendingEmailOfLinks),
    Layer.provideMerge(Sessions.layer),
    // Visible, to add Users of every Status and to read the mails sent.
    Layer.provideMerge([Users.layer, LinkTokens.layer, TransactionPostgres, MailerMemory]),
    Layer.provideMerge(HttpServer.layerServices),
    Layer.provideMerge(TestDatabase),
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({ PUBLIC_URL: "https://quack.test/ignored", ...env }),
      ),
    ),
  );

// Every browser of these tests has the same address, none: the limits are those of `sessions-limits.test.ts`.
const withApi = (env: Record<string, string> = { SIGN_UPS_PER_IP: "1000" }) =>
  Effect.provide(SessionsApi(env));

const sha256Hex = (text: string) => createHash("sha256").update(text).digest("hex");

/** How `effect` ends, and what it logs on the way, each line as its message and the User it names. */
const loggedBy = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const lines: Array<{ message: unknown; userId: unknown }> = [];

    const logger = Logger.make(({ message, fiber }) => {
      lines.push({
        message: Array.isArray(message) && message.length === 1 ? message[0] : message,
        userId: fiber.getRef(References.CurrentLogAnnotations)["userId"],
      });
    });

    const exit = yield* Effect.exit(effect).pipe(Effect.provide(Logger.layer([logger])));

    return { exit, lines };
  });

it.effect("signs a visitor up as a user, and answers with their public User", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;

    const { user } = yield* browser.signUp(asTyped("ada@example.com"));

    assert.strictEqual(user.email, "ada@example.com");
    assert.isAbove(user.id.length, 0);
    assert.strictEqual(user.role, "user");
    assert.deepStrictEqual(Object.keys(user).toSorted(), [
      "createdAt",
      "email",
      "id",
      "lastSignInAt",
      "onboardedAt",
      "profile",
      "role",
      "status",
      "timeZone",
    ]);
  }).pipe(withApi()),
);

it.effect("keeps the time zone the browser sent at sign-up", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    const tokyo = yield* Schema.decodeEffect(TimeZone)("Asia/Tokyo");

    const { user } = yield* browser.signUp(asTyped("ada.tokyo@example.com"), tokyo);

    assert.strictEqual(DateTime.zoneToString(user.timeZone), "Asia/Tokyo");
    assert.strictEqual(DateTime.zoneToString((yield* browser.me).timeZone), "Asia/Tokyo");
  }).pipe(withApi()),
);

it.effect("signs the visitor in as soon as they sign up: me answers with their User", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;

    const { user } = yield* browser.signUp(asTyped("grace@example.com"));

    assert.deepStrictEqual(yield* browser.me, user);
  }).pipe(withApi()),
);

it.effect("normalizes the email: trimmed and lowercased", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;

    const { user } = yield* browser.signUp(asTyped("  Linus@Example.COM "));

    assert.strictEqual(user.email, "linus@example.com");
    assert.strictEqual((yield* browser.me).email, "linus@example.com");
  }).pipe(withApi()),
);

it.effect("fails with EmailAlreadyTaken when a User has this email", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("margaret@example.com"));

    const error = yield* browser.signUp(asTyped("margaret@example.com")).pipe(Effect.flip);

    assert.strictEqual(error._tag, "EmailAlreadyTaken");
  }).pipe(withApi()),
);

it.effect("fails with EmailAlreadyTaken for the same email in another case", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("barbara@example.com"));

    const error = yield* browser.signUp(asTyped(" Barbara@EXAMPLE.com")).pipe(Effect.flip);

    assert.strictEqual(error._tag, "EmailAlreadyTaken");
  }).pipe(withApi()),
);

it.effect("signs a User in with their email and password, and answers with their public User", () =>
  Effect.gen(function* () {
    const { user } = yield* (yield* makeBrowser).signUp(asTyped("hedy@example.com"));
    const browser = yield* makeBrowser;

    const signedIn = yield* browser.signIn(asTyped(" Hedy@Example.com"));

    assert.deepStrictEqual({ ...signedIn.user, lastSignInAt: user.lastSignInAt }, { ...user });
    assert.deepStrictEqual(Object.keys(signedIn.user).toSorted(), [
      "createdAt",
      "email",
      "id",
      "lastSignInAt",
      "onboardedAt",
      "profile",
      "role",
      "status",
      "timeZone",
    ]);
    assert.deepStrictEqual(yield* browser.me, user);
  }).pipe(withApi()),
);

it.effect("fails a sign-in with InvalidCredentials when the password is not the User's", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* (yield* makeBrowser).signUp(asTyped("annie@example.com"));

    const error = yield* browser
      .signIn(asTyped("annie@example.com"), Redacted.make("not the password of annie"))
      .pipe(Effect.flip);

    assert.strictEqual(error._tag, "InvalidCredentials");
    assert.isTrue(Option.isNone(yield* browser.session));
  }).pipe(withApi()),
);

it.effect("fails a sign-in the same way when no User has this email", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* (yield* makeBrowser).signUp(asTyped("joan@example.com"));

    const wrongPassword = yield* browser
      .signIn(asTyped("joan@example.com"), Redacted.make("not the password of joan"))
      .pipe(Effect.flip);

    const unknownEmail = yield* browser.signIn(asTyped("nobody@example.com")).pipe(Effect.flip);

    assert.strictEqual(unknownEmail._tag, "InvalidCredentials");
    assert.deepStrictEqual(unknownEmail, wrongPassword);
  }).pipe(withApi()),
);

it.effect("opens a new Session at every sign-in, and leaves the previous one open", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    const { user } = yield* browser.signUp(asTyped("frances@example.com"));
    const atSignUp = Option.getOrThrow(yield* browser.session);

    // A sign-in with a valid session cookie on the request is tested on the routes, in `server.test.ts`:
    // this client sends the cookie to the endpoints that declare `Authentication` only.
    yield* browser.signIn(asTyped("frances@example.com"));
    const atFirstSignIn = Option.getOrThrow(yield* browser.session);
    yield* browser.signIn(asTyped("frances@example.com"));
    const atSecondSignIn = Option.getOrThrow(yield* browser.session);

    assert.lengthOf(new Set([atSignUp, atFirstSignIn, atSecondSignIn]), 3);

    for (const session of [atSignUp, atFirstSignIn, atSecondSignIn]) {
      const other = yield* makeBrowser;
      yield* other.setCookie("session", session);
      assert.deepStrictEqual(yield* other.me, user);
    }
  }).pipe(withApi()),
);

it.effect("sets the session cookie of a sign-in as the one of a sign-up", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("sophie@example.com"));

    const { setCookie } = yield* browser.signIn(asTyped("sophie@example.com"));

    assert.lengthOf(setCookie, 1);
    const [nameAndValue, ...attributes] = (setCookie[0] ?? "").split("; ");
    assert.match(nameAndValue ?? "", /^session=[A-Za-z0-9_-]{43}$/);
    assert.deepStrictEqual(attributes.toSorted(), [
      "HttpOnly",
      `Max-Age=${maxAge}`,
      "Path=/",
      "SameSite=Lax",
      "Secure",
    ]);
  }).pipe(withApi()),
);

it.effect("signs out: clears the session cookie, so the browser has no Session", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("mary@example.com"));

    const { status, setCookie } = yield* browser.signOut;

    assert.strictEqual(status, 204);
    assert.lengthOf(setCookie, 1);
    const [nameAndValue, ...attributes] = (setCookie[0] ?? "").split("; ");
    assert.strictEqual(nameAndValue, "session=");
    // The attributes of the cookie it replaces, or the browser would keep that one.
    assert.includeMembers(attributes, [
      "Max-Age=0",
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      "Secure",
    ]);
    assert.isTrue(Option.isNone(yield* browser.session));
    assert.strictEqual((yield* browser.me.pipe(Effect.flip))._tag, "Unauthenticated");
  }).pipe(withApi()),
);

it.effect("signs out without a Session: succeeds, and clears the cookie all the same", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;

    const { status, setCookie } = yield* browser.signOut;

    assert.strictEqual(status, 204);
    assertCookieCleared(setCookie);
  }).pipe(withApi()),
);

it.effect("signs a visitor up as a User who has not completed the onboarding", () =>
  Effect.gen(function* () {
    const { user } = yield* (yield* makeBrowser).signUp(asTyped("new.ada@example.com"));

    assert.isNull(user.onboardedAt);
    assert.isNull(user.profile);
  }).pipe(withApi()),
);

it.effect("fails me with Unauthenticated without a Session", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;

    const error = yield* browser.me.pipe(Effect.flip);

    assert.strictEqual(error._tag, "Unauthenticated");
  }).pipe(withApi()),
);

it.effect("fails me with Unauthenticated for a Session the server does not know", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* browser.setCookie("session", "not-a-session-the-server-opened");

    const error = yield* browser.me.pipe(Effect.flip);

    assert.strictEqual(error._tag, "Unauthenticated");
  }).pipe(withApi()),
);

it.effect(
  "fails me with Unauthenticated once the Session has expired: 30 days with no request",
  () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("katherine@example.com"));

      yield* TestClock.adjust("30 days");

      const error = yield* browser.me.pipe(Effect.flip);
      assert.strictEqual(error._tag, "Unauthenticated");
    }).pipe(withApi()),
);

it.effect("keeps a Session open until it expires: one second before the 30 days", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    const { user } = yield* browser.signUp(asTyped("ida@example.com"));

    yield* TestClock.adjust(Duration.subtract(Duration.days(30), Duration.seconds(1)));

    assert.deepStrictEqual(yield* browser.me, user);
  }).pipe(withApi()),
);

it.effect(
  "leaves a Session that has 15 days left or more as it is: no cookie, the same expiry",
  () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("evelyn@example.com"));

      yield* TestClock.adjust(sessionExtensionThreshold);
      const { status, setCookie } = yield* browser.meResponse;

      assert.strictEqual(status, 200);
      assert.deepStrictEqual(setCookie, []);

      yield* TestClock.adjust(Duration.subtract(sessionLifetime, sessionExtensionThreshold));
      assert.strictEqual((yield* browser.me.pipe(Effect.flip))._tag, "Unauthenticated");
    }).pipe(withApi()),
);

it.effect(
  "extends the Session to 30 days when less than 15 days are left, and sets the cookie again",
  () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      const { user } = yield* browser.signUp(asTyped("dorothy@example.com"));
      const token = Option.getOrThrow(yield* browser.session);

      yield* TestClock.adjust(Duration.sum(sessionExtensionThreshold, Duration.hours(1)));
      const { status, setCookie } = yield* browser.meResponse;

      assert.strictEqual(status, 200);
      assert.lengthOf(setCookie, 1);
      const [nameAndValue, ...attributes] = (setCookie[0] ?? "").split("; ");
      assert.strictEqual(nameAndValue, `session=${token}`);
      assert.deepStrictEqual(attributes.toSorted(), [
        "HttpOnly",
        `Max-Age=${maxAge}`,
        "Path=/",
        "SameSite=Lax",
        "Secure",
      ]);

      yield* TestClock.adjust(Duration.subtract(sessionLifetime, Duration.days(1)));
      assert.deepStrictEqual(yield* browser.me, user);
    }).pipe(withApi()),
);

it.effect("keeps a Session open with no limit, as long as its User comes back", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    const { user } = yield* browser.signUp(asTyped("jean@example.com"));

    for (let visit = 0; visit < 10; visit++) {
      yield* TestClock.adjust("20 days");
      assert.deepStrictEqual(yield* browser.me, user);
    }
  }).pipe(withApi()),
);

it.effect("refuses the Session of a User deleted since they signed in, and clears its cookie", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    const { user } = yield* browser.signUp(asTyped("deleted.later@example.com"));
    const admin = yield* aUser({ role: "admin" });
    yield* (yield* Users).remove(user.id, admin.id);

    const { status, setCookie } = yield* browser.meResponse;

    assert.strictEqual(status, 401);
    assertCookieCleared(setCookie);
  }).pipe(withApi()),
);

it.effect("clears the session cookie when the request has no Session", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;

    const { status, setCookie } = yield* browser.meResponse;

    assert.strictEqual(status, 401);
    assert.lengthOf(setCookie, 1);
    const [nameAndValue, ...attributes] = (setCookie[0] ?? "").split("; ");
    assert.strictEqual(nameAndValue, "session=");
    // The attributes of the cookie it replaces, or the browser would keep that one.
    assert.includeMembers(attributes, [
      "Max-Age=0",
      "Path=/",
      "HttpOnly",
      "SameSite=Lax",
      "Secure",
    ]);
  }).pipe(withApi()),
);

it.effect("clears the session cookie of a Session the server does not know", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* browser.setCookie("session", "not-a-session-the-server-opened");

    const { status, setCookie } = yield* browser.meResponse;

    assert.strictEqual(status, 401);
    assertCookieCleared(setCookie);
    assert.isTrue(Option.isNone(yield* browser.session));
  }).pipe(withApi()),
);

it.effect("clears the session cookie of a Session that has expired", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("adele@example.com"));
    const token = Option.getOrThrow(yield* browser.session);
    yield* TestClock.adjust("30 days");
    // A browser has dropped the cookie by now, at the end of its `Max-Age`: this client kept it.
    yield* browser.setCookie("session", token);

    const { status, setCookie } = yield* browser.meResponse;

    assert.strictEqual(status, 401);
    assertCookieCleared(setCookie);
    assert.isTrue(Option.isNone(yield* browser.session));
  }).pipe(withApi()),
);

it.effect("removes a Session that has expired when it is read: it opens nothing ever after", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("lynn@example.com"));
    const token = Option.getOrThrow(yield* browser.session);
    const signedUpAt = yield* Clock.currentTimeMillis;
    yield* TestClock.adjust("30 days");
    assert.strictEqual((yield* browser.me.pipe(Effect.flip))._tag, "Unauthenticated");

    // The clock goes back to a time when the Session had not expired: a Session still in the store would open.
    yield* TestClock.setTime(signedUpAt);
    yield* browser.setCookie("session", token);

    assert.strictEqual((yield* browser.me.pipe(Effect.flip))._tag, "Unauthenticated");
  }).pipe(withApi()),
);

it.effect(
  "sets the session cookie: HttpOnly, Secure, SameSite=Lax, Path=/, 30 days, no Domain",
  () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;

      const { setCookie } = yield* browser.signUp(asTyped("radia@example.com"));

      assert.lengthOf(setCookie, 1);
      const [nameAndValue, ...attributes] = (setCookie[0] ?? "").split("; ");
      assert.match(nameAndValue ?? "", /^session=[A-Za-z0-9_-]{43}$/);
      assert.deepStrictEqual(attributes.toSorted(), [
        "HttpOnly",
        `Max-Age=${maxAge}`,
        "Path=/",
        "SameSite=Lax",
        "Secure",
      ]);
    }).pipe(withApi()),
);

it.effect("stores the SHA-256 of the token, never the token, with the expiry of the Session", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    const signedUpAt = yield* DateTime.now;
    const { user } = yield* browser.signUp(asTyped("stored@example.com"));
    const token = Option.getOrThrow(yield* browser.session);

    assert.deepStrictEqual(yield* storedSessionsOf(user.id), [
      { tokenHash: sha256Hex(token), expiresAt: DateTime.addDuration(signedUpAt, sessionLifetime) },
    ]);
  }).pipe(withApi()),
);

it.effect("records the sign-up, then each sign-in, as the last sign-in of the User", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    const email = asTyped("katherine.last@example.com");
    const signedUpAt = yield* DateTime.now;

    const { user } = yield* browser.signUp(email);
    yield* TestClock.adjust("1 hour");
    const signedIn = yield* browser.signIn(email);

    const signedInAt = DateTime.addDuration(signedUpAt, "1 hour");
    assert.deepStrictEqual([user.createdAt, user.lastSignInAt], [signedUpAt, signedUpAt]);
    assert.deepStrictEqual(
      [signedIn.user.createdAt, signedIn.user.lastSignInAt],
      [signedUpAt, signedInAt],
    );
    assert.deepStrictEqual((yield* browser.me).lastSignInAt, signedInAt);
  }).pipe(withApi()),
);

it.effect.each(["suspended", "invited"] as const)(
  "refuses the sign-in of a User %s, with their password, as it refuses a wrong one",
  (status) =>
    Effect.gen(function* () {
      const user = yield* aUser({ status });

      const error = yield* (yield* makeBrowser).signIn(user.email).pipe(Effect.flip);

      assert.strictEqual(error._tag, "InvalidCredentials");
    }).pipe(withApi()),
);

it.effect("logs the refusal of a User suspended, with their password, but not of a wrong one", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    const user = yield* aUser({ status: "suspended" });

    const refused = yield* loggedBy(browser.signIn(user.email));
    const wrong = yield* loggedBy(browser.signIn(user.email, Redacted.make("not-the-password")));

    assert.deepStrictEqual(refused.lines, [
      { message: "Refused a User suspended", userId: user.id },
    ]);
    assert.deepStrictEqual(wrong.lines, []);
  }).pipe(withApi()),
);

it.effect("ends the Session of a User suspended after they signed in, and logs why", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    const { user } = yield* browser.signUp(asTyped("suspended.later@example.com"));
    yield* setStatus(user.id, "suspended");

    const { exit, lines } = yield* loggedBy(browser.meResponse);

    assert.deepStrictEqual(
      Exit.map(exit, ({ status }) => status),
      Exit.succeed(401),
    );
    assert.deepStrictEqual(lines, [{ message: "Refused a User suspended", userId: user.id }]);
    assert.deepStrictEqual(yield* storedSessionsOf(user.id), []);
  }).pipe(withApi()),
);

it.effect("sets and clears the session cookie without Secure, for an origin served over http", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;

    const signedUp = yield* browser.signUp(asTyped("ada@example.com"));
    yield* TestClock.adjust("16 days");
    const extended = yield* browser.meResponse;
    const signedOut = yield* browser.signOut;
    const refused = yield* browser.meResponse;

    for (const { setCookie } of [signedUp, extended, signedOut, refused]) {
      assert.lengthOf(setCookie, 1);
      assert.notInclude((setCookie[0] ?? "").split("; "), "Secure");
    }
  }).pipe(withApi({ COOKIE_SECURE: "false" })),
);

const modelLimits = {
  SIGN_UPS_PER_IP: "1000",
  SIGN_IN_FAILURES_PER_EMAIL: "1000",
  SIGN_IN_FAILURES_PER_IP: "1000",
  PASSWORD_RESETS_PER_EMAIL: "1000",
  PASSWORD_RESETS_PER_IP: "1000",
  PASSWORD_CHANGE_FAILURES_PER_USER: "1000",
};

it.effect(
  "answers every transition of the model as the model does",
  () =>
    Effect.gen(function* () {
      for (const [index, walk] of sessionModelWalks.entries()) {
        const browser = yield* makeBrowser;
        const email = asTyped(`model.session.${index}@example.com`);
        const { user } = yield* browser.signUp(email);
        yield* browser.signOut;

        let passwords: ReadonlyArray<Password> = [password];
        let links: ReadonlyArray<string> = [];
        // The mails sent to the User: the links, and the notices of a Password Change.
        let mailCount = 0;
        const taken: Array<string> = [];

        const chooseWithLastLink = Effect.gen(function* () {
          const chosen = Redacted.make(`the password chosen with link ${links.length}`);
          yield* browser.confirmPasswordReset(links.at(-1) ?? "", chosen);
          passwords = [...passwords, chosen];
        });

        // A request that mails nothing waits out the second `mailsTo` gives a mail to arrive.
        const requestLink = Effect.gen(function* () {
          yield* browser.requestPasswordReset(email);
          const mailed = (yield* mailsTo(email, mailCount + 1)).length > mailCount;

          if (mailed) {
            mailCount += 1;
            links = [...links, yield* mailedTokenOf(email, "/reset-password", mailCount)];
          }

          return mailed ? "mailed" : "notMailed";
        });

        const changePassword = Effect.gen(function* () {
          const chosen = Redacted.make(`the password changed to after ${passwords.length}`);
          yield* browser.changePassword(chosen, passwords.at(-1));
          passwords = [...passwords, chosen];
          // Its notice, so the next request for a link counts the mails past it.
          mailCount += 1;
          yield* mailsTo(email, mailCount);
        });

        const steps = {
          signIn: () => answerOf(browser.signIn(email, passwords.at(-1))),
          signInWithFormerPassword: () => answerOf(browser.signIn(email, passwords.at(-2))),
          signOut: () => answerOf(browser.signOut),
          suspend: () => answerOf(setStatus(user.id, "suspended")),
          reactivate: () => answerOf(setStatus(user.id, "active")),
          requestReset: () => requestLink,
          confirmReset: () => answerOf(chooseWithLastLink),
          changePassword: () => answerOf(changePassword),
          confirmReplacedLink: () =>
            answerOf(
              browser.confirmPasswordReset(
                links.at(-2) ?? "",
                Redacted.make("a password no link may set"),
              ),
            ),
          waitAnHour: () => answerOf(TestClock.adjust("1 hour")),
        };

        for (const { event, state } of walk) {
          taken.push(event.type);
          const answer = yield* steps[event.type]();

          assert.deepStrictEqual(
            { answer, signedIn: Exit.isSuccess(yield* Effect.exit(browser.me)) },
            { answer: state.context.answer, signedIn: state.value === "signedIn" },
            taken.join(" → "),
          );
        }
      }
    }).pipe(withApi(modelLimits)),
  // Past the default 5 seconds: one argon2 hash or more for most steps, and the waits for mails never sent.
  60_000,
);
