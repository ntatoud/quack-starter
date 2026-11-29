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

/** The current password proves that whoever holds the Session is the User. */
export const EmailChangeRequestPayload = Schema.Struct({ newEmail: Email, password: Password });

export const EmailChangeConfirmPayload = Schema.Struct({ token: Schema.NonEmptyString });

export class EmailChangeApi extends HttpApiGroup.make("emailChange").add(
  /**
   * Makes the new email the User's, and keeps their Sessions. Needs no Session: the token, mailed to the new email,
   * is the proof.
   */
  HttpApiEndpoint.post("confirmEmailChange", "/email-change/confirm", {
    error: [
      ExpiredLink.pipe(HttpApiSchema.status(410)),
      EmailAlreadyTaken.pipe(HttpApiSchema.status(409)),
    ],
    payload: EmailChangeConfirmPayload,
  }),
  /**
   * Mails a link to the new email, in place of any earlier one, and a notice to the current one. The email stays
   * the same until the link is opened.
   */
  HttpApiEndpoint.post("requestEmailChange", "/me/email-change", {
    error: [
      WrongPassword.pipe(HttpApiSchema.status(400)),
      EmailAlreadyTaken.pipe(HttpApiSchema.status(409)),
      TooManyAttempts.pipe(HttpApiSchema.status(429)),
    ],
    payload: EmailChangeRequestPayload,
    success: HttpApiSchema.Accepted,
  })
    .annotate(RequiredPermission, "none")
    .middleware(Authentication),
  /** The link of the pending Email Change stops working. */
  HttpApiEndpoint.delete("cancelEmailChange", "/me/email-change")
    .annotate(RequiredPermission, "none")
    .middleware(Authentication),
) {}
