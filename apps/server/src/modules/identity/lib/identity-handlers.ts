import { Api } from "@quack/contracts/api";
import { CurrentUser } from "@quack/contracts/identity/current-user";
import { sessionCookie } from "@quack/contracts/identity/authentication";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { PasswordChanges } from "#/modules/identity/lib/password-changes.ts";

export const IdentityHandlers = HttpApiBuilder.group(
  Api,
  "identity",
  Effect.fn(function* IdentityHandlers(handlers) {
    const passwordChanges = yield* PasswordChanges;

    return handlers.handleAll({
      changePassword: Effect.fn(function* changePassword({ payload }) {
        const currentUser = yield* CurrentUser;

        yield* passwordChanges.change(
          currentUser.id,
          yield* HttpApiBuilder.securityDecode(sessionCookie),
          payload,
        );
      }),
    });
  }),
);
