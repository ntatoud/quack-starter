import { NodeCrypto } from "@effect/platform-node";
import { assert, it } from "@effect/vitest";
import { Email } from "@quack/contracts/identity/user";
import type { Password } from "@quack/contracts/identity/user";
import {
  Clock,
  DateTime,
  Duration,
  Effect,
  Exit,
  Logger,
  Option,
  Redacted,
  References,
  Struct,
} from "effect";
import { Digest } from "effect/crypto";
import { TestClock } from "effect/testing";

import { sessionModelWalks } from "#/modules/sessions/session-model.ts";
import {
  aUser,
  answerOf,
  mailedTokenOf,
  mailsTo,
  makeBrowser,
  setStatus,
  storedSessionsOf,
  testApi,
} from "#/modules/testing/index.ts";
import { Users } from "#/modules/users/index.ts";

const sessionLifetime = Duration.days(30);

const maxAge = Duration.toSeconds(sessionLifetime);

const password = Redacted.make("correct horse battery staple");

/** The email as typed, not normalized: the server must normalize it. */
function asTyped(email: string) {
  return Email.make(email);
}

function assertCookieCleared(setCookie: readonly string[]) {
  assert.lengthOf(setCookie, 1);
  assert.match(setCookie[0] ?? "", /^session=; .*Max-Age=0/u);
}

function sessionsApi(env: Record<string, string>) {
  return testApi({ env: { PUBLIC_URL: "https://quack.test/ignored", ...env } });
}

// Every browser of these tests has the same address, none: the limits are those of `sessions-limits.test.ts`.
const roomyLimits = { SIGN_UPS_PER_IP: "1000" };

function withApi(env: Record<string, string> = roomyLimits) {
  return Effect.provide(sessionsApi(env));
}

it.effect("signs a visitor up as a user, and answers with their public User", () =>
  Effect.gen(function* signsVisitorUpUser() {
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
  Effect.gen(function* keepsTimeZoneBrowser() {
    const browser = yield* makeBrowser;
    const tokyo = DateTime.zoneMakeNamedUnsafe("Asia/Tokyo");

    const { user } = yield* browser.signUp(asTyped("ada.tokyo@example.com"), tokyo);

    assert.strictEqual(DateTime.zoneToString(user.timeZone), "Asia/Tokyo");
    assert.strictEqual(DateTime.zoneToString((yield* browser.me).timeZone), "Asia/Tokyo");
  }).pipe(withApi()),
);

it.effect("signs the visitor in as soon as they sign up: me answers with their User", () =>
  Effect.gen(function* signsVisitorSoonThey() {
    const browser = yield* makeBrowser;

    const { user } = yield* browser.signUp(asTyped("grace@example.com"));

    assert.deepStrictEqual(yield* browser.me, user);
  }).pipe(withApi()),
);

it.effect("normalizes the email: trimmed and lowercased", () =>
  Effect.gen(function* normalizesEmailTrimmedLowercased() {
    const browser = yield* makeBrowser;

    const { user } = yield* browser.signUp(asTyped("  Linus@Example.COM "));

    assert.strictEqual(user.email, "linus@example.com");
    assert.strictEqual((yield* browser.me).email, "linus@example.com");
  }).pipe(withApi()),
);

it.effect("fails with EmailAlreadyTaken when a User has this email", () =>
  Effect.gen(function* failsEmailAlreadyTakenWhenUser() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("margaret@example.com"));

    const error = yield* browser.signUp(asTyped("margaret@example.com")).pipe(Effect.flip);

    assert.strictEqual(error._tag, "EmailAlreadyTaken");
  }).pipe(withApi()),
);

it.effect("fails with EmailAlreadyTaken for the same email in another case", () =>
  Effect.gen(function* failsEmailAlreadyTakenSameEmail() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("barbara@example.com"));

    const error = yield* browser.signUp(asTyped(" Barbara@EXAMPLE.com")).pipe(Effect.flip);

    assert.strictEqual(error._tag, "EmailAlreadyTaken");
  }).pipe(withApi()),
);

it.effect("signs a User in with their email and password, and answers with their public User", () =>
  Effect.gen(function* signsUserTheirEmail() {
    const { user } = yield* (yield* makeBrowser).signUp(asTyped("hedy@example.com"));
    const browser = yield* makeBrowser;

    const signedIn = yield* browser.signIn(asTyped(" Hedy@Example.com"));

    assert.deepStrictEqual(
      Struct.assign(signedIn.user, { lastSignInAt: user.lastSignInAt }),
      Struct.assign(user, {}),
    );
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
  Effect.gen(function* failsSignInvalidCredentialsWhen() {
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
  Effect.gen(function* failsSignSameWay() {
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
  Effect.gen(function* opensNewSessionEvery() {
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
  Effect.gen(function* setsSessionCookieSign() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("sophie@example.com"));

    const { setCookie } = yield* browser.signIn(asTyped("sophie@example.com"));

    assert.lengthOf(setCookie, 1);
    const [nameAndValue, ...attributes] = (setCookie[0] ?? "").split("; ");
    assert.match(nameAndValue ?? "", /^session=[A-Za-z0-9_-]{43}$/u);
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
  Effect.gen(function* signsOutClearsSession() {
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
  Effect.gen(function* signsOutWithoutSession() {
    const browser = yield* makeBrowser;

    const { status, setCookie } = yield* browser.signOut;

    assert.strictEqual(status, 204);
    assertCookieCleared(setCookie);
  }).pipe(withApi()),
);

it.effect("signs a visitor up as a User who has not completed the onboarding", () =>
  Effect.gen(function* signsVisitorUpUser() {
    const { user } = yield* (yield* makeBrowser).signUp(asTyped("new.ada@example.com"));

    assert.isNull(user.onboardedAt);
    assert.isNull(user.profile);
  }).pipe(withApi()),
);

it.effect("fails me with Unauthenticated without a Session", () =>
  Effect.gen(function* failsMeUnauthenticatedWithout() {
    const browser = yield* makeBrowser;

    const error = yield* browser.me.pipe(Effect.flip);

    assert.strictEqual(error._tag, "Unauthenticated");
  }).pipe(withApi()),
);

it.effect("fails me with Unauthenticated for a Session the server does not know", () =>
  Effect.gen(function* failsMeUnauthenticatedSession() {
    const browser = yield* makeBrowser;
    yield* browser.setCookie("session", "not-a-session-the-server-opened");

    const error = yield* browser.me.pipe(Effect.flip);

    assert.strictEqual(error._tag, "Unauthenticated");
  }).pipe(withApi()),
);

const sessionExtensionThreshold = Duration.days(15);

function sha256Hex(text: string) {
  return Digest.Digest.pipe(
    Effect.flatMap((digest) => digest.digestHex(Digest.sha256, new TextEncoder().encode(text))),
    Effect.provide(NodeCrypto.layerDigest),
  );
}

it.effect(
  "fails me with Unauthenticated once the Session has expired: 30 days with no request",
  () =>
    Effect.gen(function* failsMeUnauthenticatedOnce() {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("katherine@example.com"));

      yield* TestClock.adjust("30 days");

      const error = yield* browser.me.pipe(Effect.flip);
      assert.strictEqual(error._tag, "Unauthenticated");
    }).pipe(withApi()),
);

it.effect("keeps a Session open until it expires: one second before the 30 days", () =>
  Effect.gen(function* keepsSessionOpenUntil() {
    const browser = yield* makeBrowser;
    const { user } = yield* browser.signUp(asTyped("ida@example.com"));

    yield* TestClock.adjust(Duration.subtract(Duration.days(30), Duration.seconds(1)));

    assert.deepStrictEqual(yield* browser.me, user);
  }).pipe(withApi()),
);

it.effect(
  "leaves a Session that has 15 days left or more as it is: no cookie, the same expiry",
  () =>
    Effect.gen(function* leavesSessionHas15() {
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
    Effect.gen(function* extendsSession30Days() {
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
  Effect.gen(function* keepsSessionOpenNo() {
    const browser = yield* makeBrowser;
    const { user } = yield* browser.signUp(asTyped("jean@example.com"));

    for (const _visit of Array.from({ length: 10 })) {
      yield* TestClock.adjust("20 days");
      assert.deepStrictEqual(yield* browser.me, user);
    }
  }).pipe(withApi()),
);

it.effect("refuses the Session of a User deleted since they signed in, and clears its cookie", () =>
  Effect.gen(function* refusesSessionUserDeleted() {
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
  Effect.gen(function* clearsSessionCookieWhen() {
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
  Effect.gen(function* clearsSessionCookieSession() {
    const browser = yield* makeBrowser;
    yield* browser.setCookie("session", "not-a-session-the-server-opened");

    const { status, setCookie } = yield* browser.meResponse;

    assert.strictEqual(status, 401);
    assertCookieCleared(setCookie);
    assert.isTrue(Option.isNone(yield* browser.session));
  }).pipe(withApi()),
);

it.effect("clears the session cookie of a Session that has expired", () =>
  Effect.gen(function* clearsSessionCookieSession() {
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
  Effect.gen(function* removesSessionHasExpired() {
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
    Effect.gen(function* setsSessionCookieHttpOnly() {
      const browser = yield* makeBrowser;

      const { setCookie } = yield* browser.signUp(asTyped("radia@example.com"));

      assert.lengthOf(setCookie, 1);
      const [nameAndValue, ...attributes] = (setCookie[0] ?? "").split("; ");
      assert.match(nameAndValue ?? "", /^session=[A-Za-z0-9_-]{43}$/u);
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
  Effect.gen(function* storesSHA256Token() {
    const browser = yield* makeBrowser;
    const signedUpAt = yield* DateTime.now;
    const { user } = yield* browser.signUp(asTyped("stored@example.com"));
    const token = Option.getOrThrow(yield* browser.session);

    assert.deepStrictEqual(yield* storedSessionsOf(user.id), [
      {
        expiresAt: DateTime.addDuration(signedUpAt, sessionLifetime),
        tokenHash: yield* sha256Hex(token),
      },
    ]);
  }).pipe(withApi()),
);

/** How `effect` ends, and what it logs on the way, each line as its message and the User it names. */
function loggedBy<Success, Failure, Requirements>(
  effect: Effect.Effect<Success, Failure, Requirements>,
) {
  return Effect.gen(function* runLoggedBy() {
    const lines: { message: unknown; userId: unknown }[] = [];

    const logger = Logger.make(({ message, fiber }) => {
      const { userId } = fiber.getRef(References.CurrentLogAnnotations);
      lines.push({
        message: Array.isArray(message) && message.length === 1 ? message[0] : message,
        userId,
      });
    });

    const exit = yield* Effect.exit(effect).pipe(Effect.provide(Logger.layer([logger])));

    return { exit, lines };
  });
}

const modelLimits = {
  PASSWORD_CHANGE_FAILURES_PER_USER: "1000",
  PASSWORD_RESETS_PER_EMAIL: "1000",
  PASSWORD_RESETS_PER_IP: "1000",
  SIGN_IN_FAILURES_PER_EMAIL: "1000",
  SIGN_IN_FAILURES_PER_IP: "1000",
  SIGN_UPS_PER_IP: "1000",
};

it.effect("records the sign-up, then each sign-in, as the last sign-in of the User", () =>
  Effect.gen(function* recordsSignUpThen() {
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
    Effect.gen(function* refusesSignUserTheir() {
      const user = yield* aUser({ status });

      const error = yield* (yield* makeBrowser).signIn(user.email).pipe(Effect.flip);

      assert.strictEqual(error._tag, "InvalidCredentials");
    }).pipe(withApi()),
);

it.effect("logs the refusal of a User suspended, with their password, but not of a wrong one", () =>
  Effect.gen(function* logsRefusalUserSuspended() {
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
  Effect.gen(function* endsSessionUserSuspended() {
    const browser = yield* makeBrowser;
    const { user } = yield* browser.signUp(asTyped("suspended.later@example.com"));
    yield* setStatus(user.id, "suspended");

    const { exit, lines } = yield* loggedBy(browser.meResponse);

    assert.deepStrictEqual(exit.pipe(Exit.map(({ status }) => status)), Exit.succeed(401));
    assert.deepStrictEqual(lines, [{ message: "Refused a User suspended", userId: user.id }]);
    assert.deepStrictEqual(yield* storedSessionsOf(user.id), []);
  }).pipe(withApi()),
);

it.effect("sets and clears the session cookie without Secure, for an origin served over http", () =>
  Effect.gen(function* setsClearsSessionCookie() {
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

it.effect(
  "answers every transition of the model as the model does",
  () =>
    Effect.gen(function* answersEveryTransitionModel() {
      for (const [index, walk] of sessionModelWalks.entries()) {
        const browser = yield* makeBrowser;
        const email = asTyped(`model.session.${index}@example.com`);
        const { user } = yield* browser.signUp(email);
        yield* browser.signOut;

        let passwords: readonly Password[] = [password];
        let links: readonly string[] = [];
        // The mails sent to the User: the links, and the notices of a Password Change.
        let mailCount = 0;
        const taken: string[] = [];

        const chooseWithLastLink = Effect.gen(function* chooseWithLastLink() {
          const chosen = Redacted.make(`the password chosen with link ${links.length}`);
          yield* browser.confirmPasswordReset(links.at(-1) ?? "", chosen);
          passwords = [...passwords, chosen];
        });

        // A request that mails nothing waits out the second `mailsTo` gives a mail to arrive.
        const requestLink = Effect.gen(function* requestLink() {
          yield* browser.requestPasswordReset(email);
          const mailed = (yield* mailsTo(email, mailCount + 1)).length > mailCount;

          if (mailed) {
            mailCount += 1;
            links = [...links, yield* mailedTokenOf(email, "/reset-password", mailCount)];
          }

          return mailed ? "mailed" : "notMailed";
        });

        const changePassword = Effect.gen(function* changePassword() {
          const chosen = Redacted.make(`the password changed to after ${passwords.length}`);
          yield* browser.changePassword(chosen, passwords.at(-1));
          passwords = [...passwords, chosen];
          // Its notice, so the next request for a link counts the mails past it.
          mailCount += 1;
          yield* mailsTo(email, mailCount);
        });

        const steps = {
          changePassword: () => answerOf(changePassword),
          confirmReplacedLink: () =>
            answerOf(
              browser.confirmPasswordReset(
                links.at(-2) ?? "",
                Redacted.make("a password no link may set"),
              ),
            ),
          confirmReset: () => answerOf(chooseWithLastLink),
          reactivate: () => answerOf(setStatus(user.id, "active")),
          requestReset: () => requestLink,
          signIn: () => answerOf(browser.signIn(email, passwords.at(-1))),
          signInWithFormerPassword: () => answerOf(browser.signIn(email, passwords.at(-2))),
          signOut: () => answerOf(browser.signOut),
          suspend: () => answerOf(setStatus(user.id, "suspended")),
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
