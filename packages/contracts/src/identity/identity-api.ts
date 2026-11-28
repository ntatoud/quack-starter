import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { Authentication } from "#/identity/authentication.ts";
import {
  EmailAlreadyTaken,
  ExpiredLink,
  TooManyAttempts,
  WrongPassword,
} from "#/identity/identity-errors.ts";
import { Email, Password } from "#/identity/user.ts";
import { RequiredPermission } from "#/permission.ts";

export const PasswordResetRequestPayload = Schema.Struct({ email: Email });

export const PasswordResetConfirmPayload = Schema.Struct({
  token: Schema.NonEmptyString,
  password: Password,
});

/** The current password proves that whoever holds the Session is the User. */
export const EmailChangeRequestPayload = Schema.Struct({ newEmail: Email, password: Password });

/** The current password proves that whoever holds the Session is the User. */
export const PasswordChangePayload = Schema.Struct({
  currentPassword: Password,
  newPassword: Password,
});

export const EmailChangeConfirmPayload = Schema.Struct({ token: Schema.NonEmptyString });

export class IdentityApi extends HttpApiGroup.make("identity").add(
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
  /**
   * Makes the new email the User's, and keeps their Sessions. Needs no Session: the token, mailed to the new email,
   * is the proof.
   */
  HttpApiEndpoint.post("confirmEmailChange", "/email-change/confirm", {
    payload: EmailChangeConfirmPayload,
    error: [
      ExpiredLink.pipe(HttpApiSchema.status(410)),
      EmailAlreadyTaken.pipe(HttpApiSchema.status(409)),
    ],
  }),
  /**
   * Mails a link to the new email, in place of any earlier one, and a notice to the current one. The email stays
   * the same until the link is opened.
   */
  HttpApiEndpoint.post("requestEmailChange", "/me/email-change", {
    payload: EmailChangeRequestPayload,
    success: HttpApiSchema.Accepted,
    error: [
      WrongPassword.pipe(HttpApiSchema.status(400)),
      EmailAlreadyTaken.pipe(HttpApiSchema.status(409)),
      TooManyAttempts.pipe(HttpApiSchema.status(429)),
    ],
  })
    .annotate(RequiredPermission, "none")
    .middleware(Authentication),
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
  /** The link of the pending Email Change stops working. */
  HttpApiEndpoint.delete("cancelEmailChange", "/me/email-change")
    .annotate(RequiredPermission, "none")
    .middleware(Authentication),
) {}
