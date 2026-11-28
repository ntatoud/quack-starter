import { Api } from "@quack/contracts/api";
import { CurrentUser, sessionCookie } from "@quack/contracts/identity/authentication";
import { Me } from "@quack/contracts/identity/user";
import { Effect, Option } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { clientIp } from "#/modules/sessions/lib/client-ip.ts";
import { PendingEmail } from "#/modules/sessions/lib/pending-email.ts";
import { SessionCookie } from "#/modules/sessions/lib/session-cookie.ts";
import { Sessions } from "#/modules/sessions/lib/sessions.ts";

export const SessionsHandlers = HttpApiBuilder.group(
  Api,
  "sessions",
  Effect.fn(function* (handlers) {
    const sessions = yield* Sessions;
    const cookie = yield* SessionCookie;
    const pendingEmail = yield* PendingEmail;

    return handlers.handleAll({
      signUp: Effect.fn(function* ({ payload }) {
        const { user, session } = yield* sessions.signUp(
          payload.email,
          payload.password,
          payload.timeZone,
          yield* clientIp,
        );

        yield* cookie.set(session);

        return user;
      }),
      signIn: Effect.fn(function* ({ payload }) {
        const { user, session } = yield* sessions.signIn(
          payload.email,
          payload.password,
          yield* clientIp,
        );

        yield* cookie.set(session);

        return user;
      }),
      // Not behind `Authentication`, which would refuse a request with no Session.
      signOut: Effect.fn(function* () {
        yield* sessions.signOut(yield* HttpApiBuilder.securityDecode(sessionCookie));
        yield* cookie.clear;
      }),
      me: Effect.fn(function* () {
        const currentUser = yield* CurrentUser;
        const pending = yield* pendingEmail.of(currentUser.id);

        return new Me({ ...currentUser, pendingEmail: Option.getOrNull(pending) });
      }),
    });
  }),
);
