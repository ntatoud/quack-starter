import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { Authentication } from "#/identity/authentication.ts";
import { TooManyAttempts, WrongPassword } from "#/identity/identity-errors.ts";
import { Password } from "#/identity/user.ts";
import { RequiredPermission } from "#/permission.ts";

const WrongPasswordRefused = WrongPassword.pipe(HttpApiSchema.status(400));

const TooManyAttemptsThrottled = TooManyAttempts.pipe(HttpApiSchema.status(429));

/** The current password proves that whoever holds the Session is the User. */
export const PasswordChangePayload = Schema.Struct({
  currentPassword: Password,
  newPassword: Password,
});

export class IdentityApi extends HttpApiGroup.make("identity").add(
  /** Sets the new password and ends the User's other Sessions: the one that made the change stays. */
  HttpApiEndpoint.post("changePassword", "/me/password", {
    error: [WrongPasswordRefused, TooManyAttemptsThrottled],
    payload: PasswordChangePayload,
  })
    .annotate(RequiredPermission, "none")
    .middleware(Authentication),
) {}
