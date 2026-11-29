import { Api } from "@quack/contracts/api";
import { Authentication } from "@quack/contracts/identity/authentication";
import { Email, User, UserId } from "@quack/contracts/identity/user";
import type {
  InvalidCredentials,
  TooManyAttempts,
} from "@quack/contracts/identity/identity-errors";
import type { Password, UserStatus } from "@quack/contracts/identity/user";
import { DateTime, Effect, Option, Redacted, Struct } from "effect";
import type { Layer, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { Cookies, HttpClientRequest } from "effect/http";
import type { HttpClientError } from "effect/http";
import { HttpApiMiddleware, HttpApiTest } from "effect/http-api";
import type { HttpApi, HttpApiGroup } from "effect/http-api";

import { hashPassword } from "#/modules/users/lib/password.ts";
import { userQueries } from "#/modules/users/lib/user-queries.ts";

/** Every User `aUser` stores signs in with it, unless the test gives their password hash. */
const knownPassword: Password = Redacted.make("correct horse battery staple");

// Argon2 takes tens of milliseconds by design: once for each test worker is enough.
let knownPasswordHash: string | null = null;

const hashOfKnownPassword = Effect.gen(function* hashOfKnownPassword() {
  knownPasswordHash ??= yield* hashPassword(knownPassword);

  return knownPasswordHash;
});

type ApiGroups = typeof Api extends HttpApi.HttpApi<string, infer Groups> ? Groups : never;

function withCookie(cookie?: string): Layer.Layer<HttpApiMiddleware.ForClient<Authentication>> {
  return HttpApiMiddleware.layerClient(Authentication, ({ next, request }) => {
    if (cookie === undefined) return next(request);

    return next(HttpClientRequest.setHeader(request, "cookie", cookie));
  });
}

type ApiId = typeof Api extends HttpApi.HttpApi<infer Id, infer _Groups> ? Id : never;

type GroupsClient<Identifiers extends readonly HttpApiGroup.Identifier<ApiGroups>[]> = ReturnType<
  typeof HttpApiTest.groups<ApiId, ApiGroups, Identifiers>
>;

type WithCookie = ReturnType<typeof withCookie>;

/**
 * A User of the test's own, stored with `knownPassword`, of its own email unless `fields` gives one: no endpoint
 * makes an Admin, nor a User of any Status or of any date at once. `passwordHash` stores another hash in its place,
 * one no endpoint would write, such as one of another argon2id implementation.
 */
export const aUser = Effect.fn("aUser")(function* aUser(
  fields: Partial<User> = {},
  passwordHash?: string,
) {
  const { create } = yield* userQueries;
  const id = fields.id ?? UserId.make(SecureRandom.uuidV4Unsafe());

  const user = User.make({
    createdAt: yield* DateTime.now,
    email: Email.make(`${id}@example.com`),
    id,
    lastSignInAt: null,
    onboardedAt: null,
    profile: null,
    role: "user",
    status: "active",
    timeZone: DateTime.zoneMakeNamedUnsafe("Europe/Paris"),
    ...fields,
  });

  yield* create(user, passwordHash ?? (yield* hashOfKnownPassword)).pipe(Effect.orDie);

  return user;
});

/** Sets the Status of a stored User, as an Admin would, but to any Status, and with no Admin to ask. */
export const setStatus = Effect.fn("setStatus")(function* setStatus(
  id: UserId,
  status: UserStatus,
) {
  const { findById, update } = yield* userQueries;
  const user = yield* Effect.flatMap(findById(id), Effect.fromOption).pipe(Effect.orDie);

  yield* update(User.make(Struct.assign(user, { status })));
});

/** The password hash stored for the User of `email`: no endpoint answers it. */
export const passwordHashOf = Effect.fn("passwordHashOf")(function* passwordHashOf(email: Email) {
  const { findByEmail } = yield* userQueries;
  const found = yield* Effect.flatMap(findByEmail(email), Effect.fromOption).pipe(Effect.orDie);

  return found.passwordHash;
});

/** A client of the `groups` of the `Api`, with no Session. */
export function aVisitor<const Identifiers extends readonly HttpApiGroup.Identifier<ApiGroups>[]>(
  groups: Identifiers,
): Effect.Effect<
  Effect.Success<GroupsClient<Identifiers>>,
  never,
  Exclude<Effect.Services<GroupsClient<Identifiers>>, Layer.Success<WithCookie>>
> {
  return HttpApiTest.groups(Api, groups).pipe(Effect.provide(withCookie()));
}

/** A client of the `groups` of the `Api`, with the Session `user` opens by signing in with `knownPassword`. */
export function signedIn<const Identifiers extends readonly HttpApiGroup.Identifier<ApiGroups>[]>(
  user: User,
  groups: Identifiers,
): Effect.Effect<
  Effect.Success<GroupsClient<Identifiers>>,
  HttpClientError.HttpClientError | Schema.SchemaError | InvalidCredentials | TooManyAttempts,
  | Exclude<Effect.Services<GroupsClient<Identifiers>>, Layer.Success<WithCookie>>
  | HttpApiGroup.ToService<ApiId, Extract<ApiGroups, { readonly identifier: "sessions" }>>
> {
  return Effect.gen(function* runSignedIn() {
    const visitor = yield* aVisitor(["sessions"]);

    const [, response] = yield* visitor.sessions.signIn({
      payload: { email: user.email, password: knownPassword },
      responseMode: "decoded-and-response",
    });

    const session = Cookies.getValue(response.cookies, "session");

    const cookie = session.pipe(
      Option.map((token) => `session=${token}`),
      Option.getOrUndefined,
    );

    return yield* HttpApiTest.groups(Api, groups).pipe(Effect.provide(withCookie(cookie)));
  });
}

export { knownPassword };

export type { ApiGroups, ApiId, GroupsClient, WithCookie };
