import { assert, it } from "@effect/vitest";
import { DateTime, Effect, Option, Redacted, Struct } from "effect";
import { makeBrowser } from "#/modules/testing/index.ts";
import {
  maxAge,
  asTyped,
  assertCookieCleared,
  withApi,
} from "#/modules/sessions/sessions-fixtures.ts";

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
