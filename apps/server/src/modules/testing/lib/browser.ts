import { Api } from "@quack/contracts/api";
import { Authentication } from "@quack/contracts/identity/authentication";
import { User } from "@quack/contracts/identity/user";
import type { Email, Password, TimeZone } from "@quack/contracts/identity/user";
import { DateTime, Duration, Effect, Ref } from "effect";
import { Cookies, HttpClientRequest } from "effect/http";
import type { HttpClientResponse } from "effect/http";
import { HttpApiMiddleware, HttpApiTest } from "effect/http-api";

import { knownPassword as password } from "#/modules/testing/lib/users.ts";

const paris: TimeZone = DateTime.zoneMakeNamedUnsafe("Europe/Paris");

/**
 * A browser on the sessions, password reset and identity endpoints: it keeps the cookies each answer sets, and sends them back. It signs up and
 * signs in with `knownPassword` unless told otherwise.
 */
export const makeBrowser = Effect.gen(function* makeBrowser() {
  const jar = yield* Ref.make(Cookies.empty);

  const sendJar = HttpApiMiddleware.layerClient(
    Authentication,
    Effect.fn(function* client({ next, request }) {
      const cookies = yield* Ref.get(jar);
      const cookieHeader = Cookies.toCookieHeader(cookies);

      if (Cookies.isEmpty(cookies)) return yield* next(request);

      return yield* next(HttpClientRequest.setHeader(request, "cookie", cookieHeader));
    }),
  );

  const client = yield* HttpApiTest.groups(Api, ["sessions", "passwordReset", "identity"]).pipe(
    Effect.provide(sendJar),
  );

  const keepCookies = Effect.fn(function* keepCookies(
    response: HttpClientResponse.HttpClientResponse,
  ) {
    yield* Ref.update(jar, (cookies) =>
      Cookies.fromIterable(
        Object.values(Cookies.merge(cookies, response.cookies).cookies).filter(
          (cookie) =>
            cookie.options?.maxAge === undefined ||
            Duration.isGreaterThan(Duration.fromInputUnsafe(cookie.options.maxAge), Duration.zero),
        ),
      ),
    );

    return Cookies.toSetCookieHeaders(response.cookies);
  });

  const signUp = Effect.fn(function* signUp(email: Email, timeZone: TimeZone = paris) {
    const [user, response] = yield* client.sessions.signUp({
      payload: { email, password, timeZone },
      responseMode: "decoded-and-response",
    });

    return { setCookie: yield* keepCookies(response), user };
  });

  const signIn = Effect.fn(function* signIn(email: Email, withPassword: Password = password) {
    const [user, response] = yield* client.sessions.signIn({
      payload: { email, password: withPassword },
      responseMode: "decoded-and-response",
    });

    return { setCookie: yield* keepCookies(response), user };
  });

  const signOut = Effect.gen(function* signOut() {
    const response = yield* client.sessions.signOut({ responseMode: "response-only" });

    return { setCookie: yield* keepCookies(response), status: response.status };
  });

  return {
    changePassword: (
      newPassword: Password,
      currentPassword: Password = password,
    ): ReturnType<typeof client.identity.changePassword> =>
      client.identity.changePassword({ payload: { currentPassword, newPassword } }),
    confirmPasswordReset: (
      token: string,
      newPassword: Password,
    ): ReturnType<typeof client.passwordReset.confirmPasswordReset> =>
      client.passwordReset.confirmPasswordReset({ payload: { password: newPassword, token } }),
    // The User alone, as the other endpoints answer it: `pendingEmail` reads the rest.
    me: Effect.map(client.sessions.me(), ({ pendingEmail: _pendingEmail, ...user }) =>
      User.make(user),
    ),
    meResponse: Effect.gen(function* meResponse() {
      const response = yield* client.sessions.me({ responseMode: "response-only" });

      return { setCookie: yield* keepCookies(response), status: response.status };
    }),
    pendingEmail: Effect.map(client.sessions.me(), (me) => me.pendingEmail),
    requestPasswordReset: (
      email: Email,
    ): Effect.Effect<
      number,
      Effect.Error<ReturnType<typeof client.passwordReset.requestPasswordReset>>
    > =>
      Effect.map(
        client.passwordReset.requestPasswordReset({
          payload: { email },
          responseMode: "decoded-and-response",
        }),
        ([, response]: readonly [unknown, HttpClientResponse.HttpClientResponse]) =>
          response.status,
      ),
    session: Effect.map(Ref.get(jar), (cookies) => Cookies.getValue(cookies, "session")),
    setCookie: (name: string, value: string): Effect.Effect<void> =>
      Ref.update(jar, Cookies.setUnsafe(name, value)),
    signIn,
    signOut,
    signUp,
  };
});
