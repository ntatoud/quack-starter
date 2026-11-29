import { sessionCookie } from "@quack/contracts/identity/authentication";
import { Context, DateTime, Effect, Layer } from "effect";
import { HttpEffect, HttpServerResponse } from "effect/http";
import type { HttpServerRequest } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";

import { ServerConfig } from "#/config.ts";
import type { OpenedSession } from "#/modules/sessions/lib/sessions.ts";

/** @effect-expect-leaking HttpServerRequest */
export class SessionCookie extends Context.Service<
  SessionCookie,
  {
    readonly set: (
      session: OpenedSession,
    ) => Effect.Effect<void, never, HttpServerRequest.HttpServerRequest>;
    readonly clear: Effect.Effect<void, never, HttpServerRequest.HttpServerRequest>;
  }
>()("@quack/server/sessions/SessionCookie") {
  public static readonly layer = Layer.effect(
    SessionCookie,
    Effect.gen(function* layer() {
      const cookieSecure = yield* ServerConfig.cookieSecure;

      // Clearing takes the same attributes, or the browser keeps the cookie it has.
      const attributes = {
        httpOnly: true,
        path: "/",
        sameSite: "lax",
        secure: cookieSecure,
      } as const;

      return SessionCookie.of({
        clear: HttpEffect.appendPreResponseHandler((_request, response) =>
          Effect.orDie(HttpServerResponse.expireCookie(response, sessionCookie.key, attributes)),
        ),
        set: Effect.fn("SessionCookie.set")(function* set(session) {
          yield* HttpApiBuilder.securitySetCookie(sessionCookie, session.token, {
            ...attributes,
            maxAge: DateTime.distance(yield* DateTime.now, session.expiresAt),
          });
        }),
      });
    }),
  );
}
