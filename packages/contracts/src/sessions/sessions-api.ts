import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { Authentication } from "#/identity/authentication.ts";
import {
  EmailAlreadyTaken,
  InvalidCredentials,
  TooManyAttempts,
} from "#/identity/identity-errors.ts";
import { Email, Me, Password, TimeZone, User } from "#/identity/user.ts";
import { RequiredPermission } from "#/permission.ts";

/** What a visitor types to sign up or in. A password no User can have is refused before it is checked. */
export const Credentials = Schema.Struct({ email: Email, password: Password });

export const SignInPayload = Credentials;

/** The time zone is the browser's: the User changes it later in the settings. */
export const SignUpPayload = Schema.Struct({ ...Credentials.fields, timeZone: TimeZone });

export class SessionsApi extends HttpApiGroup.make("sessions").add(
  HttpApiEndpoint.post("signUp", "/sign-up", {
    payload: SignUpPayload,
    success: User,
    error: [
      EmailAlreadyTaken.pipe(HttpApiSchema.status(409)),
      TooManyAttempts.pipe(HttpApiSchema.status(429)),
    ],
  }),
  HttpApiEndpoint.post("signIn", "/sign-in", {
    payload: SignInPayload,
    success: User,
    error: [
      InvalidCredentials.pipe(HttpApiSchema.status(401)),
      TooManyAttempts.pipe(HttpApiSchema.status(429)),
    ],
  }),
  HttpApiEndpoint.post("signOut", "/sign-out"),
  HttpApiEndpoint.get("me", "/me", {
    success: Me,
  })
    .annotate(RequiredPermission, "none")
    .middleware(Authentication),
) {}
