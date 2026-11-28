import { Api } from "@quack/contracts/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { PasswordResets } from "#/modules/password-reset/lib/password-resets.ts";
import { clientIp } from "#/modules/sessions/index.ts";

export const PasswordResetHandlers = HttpApiBuilder.group(
  Api,
  "passwordReset",
  Effect.fn(function* (handlers) {
    const passwordResets = yield* PasswordResets;

    return handlers.handleAll({
      requestPasswordReset: Effect.fn(function* ({ payload }) {
        yield* passwordResets.request(payload.email, yield* clientIp);
      }),
      confirmPasswordReset: ({ payload }) =>
        passwordResets.confirm(payload.token, payload.password),
    });
  }),
);
