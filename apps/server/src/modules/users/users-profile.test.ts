import { assert, it } from "@effect/vitest";
import { Api } from "@quack/contracts/api";
import { Authentication } from "@quack/contracts/identity/authentication";
import { Forbidden, Unauthenticated } from "@quack/contracts/identity/identity-errors";
import type { TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import { CountryCode, Profile } from "@quack/contracts/identity/profile";
import { Email, User } from "@quack/contracts/identity/user";
import type { TimeZone, UserId } from "@quack/contracts/identity/user";
import { TodoId, TodoTitle } from "@quack/contracts/todos/todo";
import { OnboardingPayload } from "@quack/contracts/users/users-api";
import { DateTime, Effect, Redacted, Schema, Struct } from "effect";
import { SecureRandom } from "effect/crypto";
import type { HttpClientError } from "effect/http";
import { HttpApiMiddleware, HttpApiTest } from "effect/http-api";
import { TestClock } from "effect/testing";
import { aUser, knownPassword, passwordHashOf, signedIn } from "#/modules/testing/index.ts";
import { UsersApi, firstPage, aSignedInUser, visitor } from "#/modules/users/users-fixtures.ts";
import type { CallError } from "#/modules/users/users-fixtures.ts";

function zone(name: string): TimeZone {
  return DateTime.zoneMakeNamedUnsafe(name);
}

const paris = zone("Europe/Paris");

type SignedInClient = Effect.Success<typeof aSignedInUser>["client"];

/** The Current User, as the other endpoints answer it. */
function currentUserOf(client: SignedInClient): Effect.Effect<User, CallError> {
  return Effect.map(client.sessions.me(), ({ pendingEmail: _pendingEmail, ...user }) =>
    User.make(user),
  );
}

function aProfile(firstName: string): Profile {
  return Profile.make({
    avatarUrl: null,
    country: CountryCode.make("GB"),
    firstName,
    jobTitle: "Analyst",
    lastName: "Lovelace",
    team: "engineering",
  });
}

const nameOfAda = OnboardingPayload.make({ firstName: "Ada", lastName: "Lovelace" });

/** The Permission an endpoint refused the caller, or `allowed` when it let them past, whatever it answered then. */
function permissionRefused<Success, Failure>(
  call: Effect.Effect<Success, Failure>,
): Effect.Effect<string | undefined> {
  return Effect.match(call, {
    onFailure: (error) => {
      if (Schema.is(Forbidden)(error)) return error.permission;

      return "allowed";
    },
    onSuccess: () => "allowed",
  });
}

const sessionsVisitor = HttpApiTest.groups(Api, ["sessions"]).pipe(
  Effect.provide(
    HttpApiMiddleware.layerClient(Authentication, ({ next, request }) => next(request)),
  ),
);

/** The User the credentials sign in, or the tag of the error that refused them. */
function signInWith(
  email: Email,
  password: typeof knownPassword,
): Effect.Effect<
  UserId | "InvalidCredentials",
  HttpClientError.HttpClientError | Schema.SchemaError | TooManyAttempts,
  Effect.Services<typeof sessionsVisitor>
> {
  return sessionsVisitor.pipe(
    Effect.flatMap((client) =>
      client.sessions.signIn({ payload: { email, password } }).pipe(
        Effect.map(({ id }) => id),
        Effect.catchTag("InvalidCredentials", (failure) => Effect.succeed(failure._tag)),
      ),
    ),
  );
}

// Computed apart from this module, with `argon2Sync` of node:crypto, the password `knownPassword` and the salt
// 00 01 02 ... 0f.
const hashOfAnotherImplementation =
  "$argon2id$v=19$m=19456,t=2,p=1$AAECAwQFBgcICQoLDA0ODw$gYJZtjEAJqjg26xdLmknq8/bB7MiWPrE9hsYuA+SkIU";

// The same password and salt, hashed with other costs.
const hashOfOtherCosts =
  "$argon2id$v=19$m=8192,t=3,p=1$AAECAwQFBgcICQoLDA0ODw$lHMS9i5KyG9jybYi8UewBhhGc59T3QDy0iNs0D20E6w";

it.effect("updates the Profile of the Current User: me answers with it from then on", () =>
  Effect.gen(function* updatesProfileCurrentUser() {
    const { client } = yield* aSignedInUser;
    const before = yield* currentUserOf(client);

    const updated = yield* client.users.updateProfile({ payload: aProfile("Ada") });

    const expected = User.make(Struct.assign(before, { profile: aProfile("Ada") }));

    assert.deepStrictEqual(updated, expected);
    assert.deepStrictEqual((yield* client.sessions.me()).profile, aProfile("Ada"));
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("replaces the whole Profile at each update", () =>
  Effect.gen(function* replacesWholeProfileEach() {
    const { client } = yield* aSignedInUser;
    const augusta = Profile.make(Struct.assign(aProfile("Augusta"), { country: null, team: null }));
    yield* client.users.updateProfile({ payload: aProfile("Ada") });

    yield* client.users.updateProfile({ payload: augusta });

    assert.deepStrictEqual((yield* client.sessions.me()).profile, augusta);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("updates the Profile and the time zone of the Current User only", () =>
  Effect.gen(function* updatesProfileTimeZone() {
    const { client: ada } = yield* aSignedInUser;
    const { client: charles } = yield* aSignedInUser;

    yield* ada.users.updateProfile({ payload: aProfile("Ada") });
    yield* ada.users.updateTimeZone({
      payload: { timeZone: zone("Asia/Tokyo") },
    });

    const other = yield* charles.sessions.me();
    assert.isNull(other.profile);
    assert.strictEqual(DateTime.zoneToString(other.timeZone), "Europe/Paris");
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("changes the time zone of the Current User: me answers with it from then on", () =>
  Effect.gen(function* changesTimeZoneCurrent() {
    const { client } = yield* aSignedInUser;
    const newYork = zone("America/New_York");

    const updated = yield* client.users.updateTimeZone({ payload: { timeZone: newYork } });

    assert.strictEqual(DateTime.zoneToString(updated.timeZone), "America/New_York");
    assert.deepStrictEqual(
      DateTime.zoneToString((yield* client.sessions.me()).timeZone),
      "America/New_York",
    );
  }).pipe(Effect.provide(UsersApi)),
);

it.effect(
  "completes the onboarding: the name makes the Profile, nothing else filled in, and the date is set",
  () =>
    Effect.gen(function* completesOnboardingNameMakes() {
      const { client } = yield* aSignedInUser;
      const before = yield* currentUserOf(client);
      const now = yield* DateTime.now;

      const onboarded = yield* client.users.completeOnboarding({ payload: nameOfAda });

      const expected = User.make(
        Struct.assign(before, {
          onboardedAt: now,
          profile: Profile.make({
            avatarUrl: null,
            country: null,
            firstName: "Ada",
            jobTitle: "",
            lastName: "Lovelace",
            team: null,
          }),
          timeZone: paris,
        }),
      );

      assert.deepStrictEqual(onboarded, expected);
      assert.deepStrictEqual((yield* client.sessions.me()).profile, onboarded.profile);
    }).pipe(Effect.provide(UsersApi)),
);

it.effect(
  "completes the onboarding again: changes the name, keeps the rest and the first date",
  () =>
    Effect.gen(function* completesOnboardingAgainChanges() {
      const { client } = yield* aSignedInUser;
      yield* client.users.updateProfile({ payload: aProfile("Ada") });
      const first = yield* client.users.completeOnboarding({ payload: nameOfAda });
      yield* TestClock.adjust("1 hour");

      const again = yield* client.users.completeOnboarding({
        payload: { ...nameOfAda, lastName: "Byron" },
      });

      const expected = Profile.make(Struct.assign(aProfile("Ada"), { lastName: "Byron" }));

      assert.deepStrictEqual(again.profile, expected);
      assert.deepStrictEqual(again.onboardedAt, first.onboardedAt);
    }).pipe(Effect.provide(UsersApi)),
);

it.effect("refuses the Current User's endpoints to a visitor with Unauthenticated, 401", () =>
  Effect.gen(function* refusesCurrentUserS() {
    const client = yield* visitor;

    const errors = [
      yield* client.users.updateProfile({ payload: aProfile("Ada") }).pipe(Effect.flip),
      yield* client.users.updateTimeZone({ payload: { timeZone: paris } }).pipe(Effect.flip),
      yield* client.users.completeOnboarding({ payload: nameOfAda }).pipe(Effect.flip),
    ];

    const response = yield* client.users.updateTimeZone({
      payload: { timeZone: paris },
      responseMode: "response-only",
    });

    assert.deepStrictEqual(errors, [
      Unauthenticated.make({}),
      Unauthenticated.make({}),
      Unauthenticated.make({}),
    ]);
    assert.strictEqual(response.status, 401);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect.each([
  [
    "user",
    ["allowed", "allowed", "allowed", "users:list", "users:read", "users:write", "users:delete"],
  ],
  ["admin", ["allowed", "allowed", "allowed", "allowed", "allowed", "allowed", "allowed"]],
] as const)(
  "gives a %s the Permissions of their Role, and refuses the others",
  ([role, expected]) =>
    Effect.gen(function* givesPermissionsTheirRole() {
      const client = yield* signedIn(yield* aUser({ role }), ["todos", "users"]);
      const params = { id: (yield* aUser()).id };
      const unknownTodo = { id: TodoId.make(SecureRandom.uuidV4Unsafe()) };

      const outcomes = [
        yield* permissionRefused(client.todos.list()),
        yield* permissionRefused(
          client.todos.create({ payload: { title: TodoTitle.make("Ship") } }),
        ),
        yield* permissionRefused(client.todos.remove({ params: unknownTodo })),
        yield* permissionRefused(client.users.list({ query: firstPage })),
        yield* permissionRefused(client.users.get({ params })),
        yield* permissionRefused(client.users.update({ params, payload: { role: "user" } })),
        yield* permissionRefused(client.users.remove({ params })),
      ];

      assert.deepStrictEqual(outcomes, [...expected]);
    }).pipe(Effect.provide(UsersApi)),
);

it.effect(
  "stores a password as argon2id at m=19456, t=2, p=1, salted for each User, with a 16 byte salt and a 32 byte tag",
  () =>
    Effect.gen(function* storesPasswordArgon2idM() {
      const client = yield* sessionsVisitor;
      const ada = Email.make("ada.hash@example.com");
      const grace = Email.make("grace.hash@example.com");
      const emails = [ada, grace];

      for (const email of emails) {
        yield* client.sessions.signUp({
          payload: { email, password: knownPassword, timeZone: paris },
        });
      }

      const hashes = [yield* passwordHashOf(ada), yield* passwordHashOf(grace)];

      // Base64 without padding: 16 bytes are 22 characters, 32 bytes are 43.
      for (const hash of hashes) {
        assert.match(
          hash,
          /^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/u,
        );
      }

      assert.notStrictEqual(hashes[0], hashes[1]);
    }).pipe(Effect.provide(UsersApi)),
);

it.effect.each([
  ["made by another argon2id implementation", hashOfAnotherImplementation],
  ["of costs other than the current ones", hashOfOtherCosts],
] as const)("signs a User in with a stored hash %s, and refuses another password", ([, hash]) =>
  Effect.gen(function* signInWithStoredHash() {
    const user = yield* aUser({}, hash);

    assert.strictEqual(yield* signInWith(user.email, knownPassword), user.id);
    assert.strictEqual(
      yield* signInWith(user.email, Redacted.make("another password")),
      "InvalidCredentials",
    );
  }).pipe(Effect.provide(UsersApi)),
);

it.effect.each([
  "",
  "not a hash",
  "$2b$10$abcdefghijklmnopqrstuv",
  hashOfAnotherImplementation.slice(0, -1),
])(
  "refuses the sign-in of a User whose stored hash %j cannot be read, as a wrong password",
  (hash) =>
    Effect.gen(function* refusesSignUserWhose() {
      const user = yield* aUser({}, hash);

      assert.strictEqual(yield* signInWith(user.email, knownPassword), "InvalidCredentials");
    }).pipe(Effect.provide(UsersApi)),
);
