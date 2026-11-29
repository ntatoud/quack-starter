import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { ExpiredLink, TooManyAttempts } from "#/identity/identity-errors.ts";
import { Email, Password } from "#/identity/user.ts";

const TooManyAttemptsThrottled = TooManyAttempts.pipe(HttpApiSchema.status(429));

const ExpiredLinkGone = ExpiredLink.pipe(HttpApiSchema.status(410));

export const PasswordResetRequestPayload = Schema.Struct({ email: Email });

export const PasswordResetConfirmPayload = Schema.Struct({
  password: Password,
  token: Schema.NonEmptyString,
});

export class PasswordResetApi extends HttpApiGroup.make("passwordReset").add(
  /** Accepted whether a User has the email or not, so the answer says nothing of it. */
  HttpApiEndpoint.post("requestPasswordReset", "/password-reset", {
    error: TooManyAttemptsThrottled,
    payload: PasswordResetRequestPayload,
    success: HttpApiSchema.Accepted,
  }),
  /** Sets the new password and ends every Session of the User, without signing them in. */
  HttpApiEndpoint.post("confirmPasswordReset", "/password-reset/confirm", {
    error: ExpiredLinkGone,
    payload: PasswordResetConfirmPayload,
  }),
) {}
