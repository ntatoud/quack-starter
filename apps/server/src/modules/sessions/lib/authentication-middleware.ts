import { Authentication } from "@quack/contracts/identity/authentication";
import { Effect, Layer, Option } from "effect";

import { callAs, McpCaller, sessionCaller } from "#/modules/permissions/index.ts";
import { SessionCookie } from "#/modules/sessions/lib/session-cookie.ts";
import { Sessions } from "#/modules/sessions/lib/sessions.ts";

export const AuthenticationMiddleware = Layer.effect(
  Authentication,
  Effect.gen(function* AuthenticationMiddleware() {
    const sessions = yield* Sessions;
    const cookie = yield* SessionCookie;

    return Authentication.of({
      session: Effect.fn(function* session(httpEffect, { credential, endpoint }) {
        // Only the MCP transport calls the `Api` in process with a caller; no request from the network
        // can put one in the context.
        const mcpCaller = yield* Effect.serviceOption(McpCaller);

        if (Option.isSome(mcpCaller)) {
          return yield* callAs(httpEffect, endpoint, mcpCaller.value);
        }

        const { user, extendedUntil } = yield* sessions
          .authenticate(credential)
          .pipe(Effect.tapError(() => cookie.clear));

        if (Option.isSome(extendedUntil)) {
          yield* cookie.set({ expiresAt: extendedUntil.value, token: credential });
        }

        return yield* callAs(httpEffect, endpoint, sessionCaller(user));
      }),
    });
  }),
);
