import { Api } from "@quack/contracts/api";
import { CurrentUser } from "@quack/contracts/identity/current-user";
import { sessionCookie } from "@quack/contracts/identity/authentication";
import { Me } from "@quack/contracts/identity/user";
import { Effect, Option, Struct } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { clientIp } from "#/modules/sessions/lib/client-ip.ts";
import { PendingEmail } from "#/modules/sessions/lib/pending-email.ts";
import { SessionCookie } from "#/modules/sessions/lib/session-cookie.ts";
import { Sessions } from "#/modules/sessions/lib/sessions.ts";

export const SessionsHandlers = HttpApiBuilder.group(
  Api,
  "sessions",
  Effect.fn(function* SessionsHandlers(handlers) {
    const sessions = yield* Sessions;
    const cookie = yield* SessionCookie;
    const pendingEmail = yield* PendingEmail;

    return handlers.handleAll({
      me: Effect.fn(function* me() {
        const currentUser = yield* CurrentUser;
        const pending = yield* pendingEmail.of(currentUser.id);

        return Me.make(Struct.assign(currentUser, { pendingEmail: Option.getOrNull(pending) }));
      }),
      signIn: Effect.fn(function* signIn({ payload }) {
        const { user, session } = yield* sessions.signIn(
          payload.email,
          payload.password,
          yield* clientIp,
        );

        yield* cookie.set(session);

        return user;
      }),
      // Not behind `Authentication`, which would refuse a request with no Session.
      signOut: Effect.fn(function* signOut() {
        yield* sessions.signOut(yield* HttpApiBuilder.securityDecode(sessionCookie));
        yield* cookie.clear;
      }),
      signUp: Effect.fn(function* signUp({ payload }) {
        const { user, session } = yield* sessions.signUp(payload, yield* clientIp);

        yield* cookie.set(session);

        return user;
      }),
    });
  }),
);
