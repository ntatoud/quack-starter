import { Schema } from "effect";

import { Permission } from "#/permission.ts";

export const Unauthenticated = Schema.TaggedStruct("Unauthenticated", {});

export type Unauthenticated = typeof Unauthenticated.Type;

export const EmailAlreadyTaken = Schema.TaggedStruct("EmailAlreadyTaken", {});

export type EmailAlreadyTaken = typeof EmailAlreadyTaken.Type;

/** One error for both cases: the answer does not say whether a User has the email. */
export const InvalidCredentials = Schema.TaggedStruct("InvalidCredentials", {});

export type InvalidCredentials = typeof InvalidCredentials.Type;

/** The current password a signed-in User typed to confirm a change is not theirs. */
export const WrongPassword = Schema.TaggedStruct("WrongPassword", {});

export type WrongPassword = typeof WrongPassword.Type;

/** A link sent by email that was used, has expired, or never existed: the answer does not say which. */
export const ExpiredLink = Schema.TaggedStruct("ExpiredLink", {});

export type ExpiredLink = typeof ExpiredLink.Type;

export const TooManyAttempts = Schema.TaggedStruct("TooManyAttempts", {
  /** Seconds. */
  retryAfter: Schema.Int,
});

export type TooManyAttempts = typeof TooManyAttempts.Type;

/** The caller is known, but lacks the Permission the endpoint requires. */
export const Forbidden = Schema.TaggedStruct("Forbidden", {
  /** Absent when the endpoint declares no Permission, which refuses every caller. */
  permission: Schema.optionalKey(Permission),
});

export type Forbidden = typeof Forbidden.Type;

export function forbiddenMessage(error: Forbidden): string {
  if (error.permission === undefined) {
    return "No Permission opens this endpoint";
  }

  return `The Permission ${error.permission} is required`;
}
