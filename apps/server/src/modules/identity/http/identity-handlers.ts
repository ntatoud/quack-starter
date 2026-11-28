import { Api } from "@quack/contracts/api";
import { CurrentUser, sessionCookie } from "@quack/contracts/identity/authentication";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { EmailChanges } from "#/modules/identity/application/email-changes.ts";
import { PasswordChanges } from "#/modules/identity/application/password-changes.ts";

export const IdentityHandlers = HttpApiBuilder.group(
  Api,
  "identity",
  Effect.fn(function* (handlers) {
    const emailChanges = yield* EmailChanges;
    const passwordChanges = yield* PasswordChanges;

    return handlers.handleAll({
      confirmEmailChange: ({ payload }) => emailChanges.confirm(payload.token),
      requestEmailChange: Effect.fn(function* ({ payload }) {
        const currentUser = yield* CurrentUser;

        yield* emailChanges.request(currentUser.id, payload.newEmail, payload.password);
      }),
      changePassword: Effect.fn(function* ({ payload }) {
        const currentUser = yield* CurrentUser;

        yield* passwordChanges.change(
          currentUser.id,
          yield* HttpApiBuilder.securityDecode(sessionCookie),
          payload.currentPassword,
          payload.newPassword,
        );
      }),
      cancelEmailChange: Effect.fn(function* () {
        const currentUser = yield* CurrentUser;

        yield* emailChanges.cancel(currentUser.id);
      }),
    });
  }),
);
