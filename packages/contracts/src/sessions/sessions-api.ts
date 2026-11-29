import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { Authentication } from "#/identity/authentication.ts";
import {
  EmailAlreadyTaken,
  InvalidCredentials,
  TooManyAttempts,
} from "#/identity/identity-errors.ts";
import { Email, Password, TimeZone, User, Me } from "#/identity/user.ts";
import { RequiredPermission } from "#/permission.ts";

const EmailAlreadyTakenConflict = EmailAlreadyTaken.pipe(HttpApiSchema.status(409));

const InvalidCredentialsUnauthorized = InvalidCredentials.pipe(HttpApiSchema.status(401));

const TooManyAttemptsThrottled = TooManyAttempts.pipe(HttpApiSchema.status(429));

/** What a visitor types to sign up or in. A password no User can have is refused before it is checked. */
export const Credentials = Schema.Struct({ email: Email, password: Password });

export const SignInPayload = Credentials;

/** The time zone is the browser's: the User changes it later in the settings. */
export const SignUpPayload = Schema.Struct({ ...Credentials.fields, timeZone: TimeZone });

export class SessionsApi extends HttpApiGroup.make("sessions").add(
  HttpApiEndpoint.post("signUp", "/sign-up", {
    error: [EmailAlreadyTakenConflict, TooManyAttemptsThrottled],
    payload: SignUpPayload,
    success: User,
  }),
  HttpApiEndpoint.post("signIn", "/sign-in", {
    error: [InvalidCredentialsUnauthorized, TooManyAttemptsThrottled],
    payload: SignInPayload,
    success: User,
  }),
  HttpApiEndpoint.post("signOut", "/sign-out"),
  HttpApiEndpoint.get("me", "/me", {
    success: Me,
  })
    .annotate(RequiredPermission, "none")
    .middleware(Authentication),
) {}
