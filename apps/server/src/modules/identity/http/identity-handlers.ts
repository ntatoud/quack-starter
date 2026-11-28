import { Api } from "@quack/contracts/api";
import { CurrentUser } from "@quack/contracts/identity/authentication";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { EmailChanges } from "#/modules/identity/application/email-changes.ts";
import { PasswordResets } from "#/modules/identity/application/password-resets.ts";
import { clientIp } from "#/modules/sessions/index.ts";

export const IdentityHandlers = HttpApiBuilder.group(
  Api,
  "identity",
  Effect.fn(function* (handlers) {
    const passwordResets = yield* PasswordResets;
    const emailChanges = yield* EmailChanges;

    return handlers.handleAll({
      requestPasswordReset: Effect.fn(function* ({ payload }) {
        yield* passwordResets.request(payload.email, yield* clientIp);
      }),
      confirmPasswordReset: ({ payload }) =>
        passwordResets.confirm(payload.token, payload.password),
      confirmEmailChange: ({ payload }) => emailChanges.confirm(payload.token),
      requestEmailChange: Effect.fn(function* ({ payload }) {
        const currentUser = yield* CurrentUser;

        yield* emailChanges.request(currentUser.id, payload.newEmail, payload.password);
      }),
      cancelEmailChange: Effect.fn(function* () {
        const currentUser = yield* CurrentUser;

        yield* emailChanges.cancel(currentUser.id);
      }),
    });
  }),
);
