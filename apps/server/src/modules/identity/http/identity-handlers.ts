import { Api } from "@quack/contracts/api";
import { CurrentUser, sessionCookie } from "@quack/contracts/identity/authentication";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { PasswordChanges } from "#/modules/identity/application/password-changes.ts";

export const IdentityHandlers = HttpApiBuilder.group(
  Api,
  "identity",
  Effect.fn(function* (handlers) {
    const passwordChanges = yield* PasswordChanges;

    return handlers.handleAll({
      changePassword: Effect.fn(function* ({ payload }) {
        const currentUser = yield* CurrentUser;

        yield* passwordChanges.change(
          currentUser.id,
          yield* HttpApiBuilder.securityDecode(sessionCookie),
          payload.currentPassword,
          payload.newPassword,
        );
      }),
    });
  }),
);
