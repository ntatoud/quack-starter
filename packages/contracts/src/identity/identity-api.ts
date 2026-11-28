import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { Authentication } from "#/identity/authentication.ts";
import { ExpiredLink, TooManyAttempts, WrongPassword } from "#/identity/identity-errors.ts";
import { Email, Password } from "#/identity/user.ts";
import { RequiredPermission } from "#/permission.ts";

/** The current password proves that whoever holds the Session is the User. */
export const PasswordChangePayload = Schema.Struct({
  currentPassword: Password,
  newPassword: Password,
});

export class IdentityApi extends HttpApiGroup.make("identity").add(
  /** Sets the new password and ends the User's other Sessions: the one that made the change stays. */
  HttpApiEndpoint.post("changePassword", "/me/password", {
    payload: PasswordChangePayload,
    error: [
      WrongPassword.pipe(HttpApiSchema.status(400)),
      TooManyAttempts.pipe(HttpApiSchema.status(429)),
    ],
  })
    .annotate(RequiredPermission, "none")
    .middleware(Authentication),
) {}
