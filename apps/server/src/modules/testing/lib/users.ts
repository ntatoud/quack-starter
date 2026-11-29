import { Api } from "@quack/contracts/api";
import { Authentication } from "@quack/contracts/identity/authentication";
import { Email, User, UserId } from "@quack/contracts/identity/user";
import type { Password, UserStatus } from "@quack/contracts/identity/user";
import { DateTime, Effect, Option, Redacted, Struct } from "effect";
import { Cookies, HttpClientRequest } from "effect/http";
import { HttpApiMiddleware, HttpApiTest } from "effect/http-api";
import type { HttpApi, HttpApiGroup } from "effect/http-api";

import { hashPassword } from "#/modules/users/lib/password.ts";
import { userQueries } from "#/modules/users/lib/user-queries.ts";

/** Every User `aUser` stores signs in with it, unless the test gives their password hash. */
export const knownPassword: Password = Redacted.make("correct horse battery staple");

// Argon2 takes tens of milliseconds by design: once for each test worker is enough.
let knownPasswordHash: string | null = null;

const hashOfKnownPassword = Effect.gen(function* () {
  knownPasswordHash ??= yield* hashPassword(knownPassword);

  return knownPasswordHash;
});

/**
 * A User of the test's own, stored with `knownPassword`, of its own email unless `fields` gives one: no endpoint
 * makes an Admin, nor a User of any Status or of any date at once. `passwordHash` stores another hash in its place,
 * one no endpoint would write, such as one of another argon2id implementation.
 */
export const aUser = Effect.fn("aUser")(function* (
  fields: Partial<User> = {},
  passwordHash?: string,
) {
  const { create } = yield* userQueries;
  const id = fields.id ?? UserId.make(crypto.randomUUID());

  const user = User.make({
    id,
    email: Email.make(`${id}@example.com`),
    role: "user",
    status: "active",
    createdAt: yield* DateTime.now,
    lastSignInAt: null,
    onboardedAt: null,
    timeZone: DateTime.zoneMakeNamedUnsafe("Europe/Paris"),
    profile: null,
    ...fields,
  });

  yield* create(user, passwordHash ?? (yield* hashOfKnownPassword)).pipe(Effect.orDie);

  return user;
});

/** Sets the Status of a stored User, as an Admin would, but to any Status, and with no Admin to ask. */
export const setStatus = Effect.fn("setStatus")(function* (id: UserId, status: UserStatus) {
  const { findById, update } = yield* userQueries;
  const user = yield* Effect.flatMap(findById(id), Effect.fromOption).pipe(Effect.orDie);

  yield* update(User.make(Struct.assign(user, { status })));
});

/** The password hash stored for the User of `email`: no endpoint answers it. */
export const passwordHashOf = Effect.fn("passwordHashOf")(function* (email: Email) {
  const { findByEmail } = yield* userQueries;
  const found = yield* Effect.flatMap(findByEmail(email), Effect.fromOption).pipe(Effect.orDie);

  return found.passwordHash;
});

export type ApiGroups = typeof Api extends HttpApi.HttpApi<string, infer Groups> ? Groups : never;

const withCookie = (cookie?: string) =>
  HttpApiMiddleware.layerClient(Authentication, ({ next, request }) =>
    next(cookie === undefined ? request : HttpClientRequest.setHeader(request, "cookie", cookie)),
  );

/** A client of the `groups` of the `Api`, with no Session. */
export const aVisitor = <const Identifiers extends readonly HttpApiGroup.Identifier<ApiGroups>[]>(
  groups: Identifiers,
) => HttpApiTest.groups(Api, groups).pipe(Effect.provide(withCookie()));

/** A client of the `groups` of the `Api`, with the Session `user` opens by signing in with `knownPassword`. */
export const signedIn = <const Identifiers extends readonly HttpApiGroup.Identifier<ApiGroups>[]>(
  user: User,
  groups: Identifiers,
) =>
  Effect.gen(function* () {
    const visitor = yield* aVisitor(["sessions"]);

    const [, response] = yield* visitor.sessions.signIn({
      payload: { email: user.email, password: knownPassword },
      responseMode: "decoded-and-response",
    });

    const session = Cookies.getValue(response.cookies, "session");

    return yield* HttpApiTest.groups(Api, groups).pipe(
      Effect.provide(
        withCookie(
          session.pipe(
            Option.map((token) => `session=${token}`),
            Option.getOrUndefined,
          ),
        ),
      ),
    );
  });
