import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { ExpiredLink, TooManyAttempts } from "#/identity/identity-errors.ts";
import { Email, Password } from "#/identity/user.ts";

export const PasswordResetRequestPayload = Schema.Struct({ email: Email });

export const PasswordResetConfirmPayload = Schema.Struct({
  token: Schema.NonEmptyString,
  password: Password,
});

export class PasswordResetApi extends HttpApiGroup.make("passwordReset").add(
  /** Accepted whether a User has the email or not, so the answer says nothing of it. */
  HttpApiEndpoint.post("requestPasswordReset", "/password-reset", {
    payload: PasswordResetRequestPayload,
    success: HttpApiSchema.Accepted,
    error: TooManyAttempts.pipe(HttpApiSchema.status(429)),
  }),
  /** Sets the new password and ends every Session of the User, without signing them in. */
  HttpApiEndpoint.post("confirmPasswordReset", "/password-reset/confirm", {
    payload: PasswordResetConfirmPayload,
    error: ExpiredLink.pipe(HttpApiSchema.status(410)),
  }),
) {}
