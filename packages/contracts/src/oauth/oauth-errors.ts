import { Schema } from "effect";

/** The codes of RFC 6749 s4.1.2.1 and RFC 8707 an authorization request is refused with. */
export const AuthorizationErrorCode = Schema.Literals([
  "invalid_request",
  "invalid_client",
  "unsupported_response_type",
  "invalid_scope",
  "invalid_target",
]);

export type AuthorizationErrorCode = typeof AuthorizationErrorCode.Type;

/**
 * An authorization request Quack refuses, as an OAuth error. `redirect_uri` is present once the AI
 * Client and its redirect URI are verified: only then may the error be sent back to the AI Client
 * (RFC 6749 s4.1.2.1); before, the page shows it to the User.
 */
export const AuthorizationRequestRefused = Schema.TaggedStruct("AuthorizationRequestRefused", {
  error: AuthorizationErrorCode,
  error_description: Schema.String,
  redirect_uri: Schema.optionalKey(Schema.String),
});

export type AuthorizationRequestRefused = typeof AuthorizationRequestRefused.Type;

/** A decision on an authorization request that does not come from the consent page of the User's Session. */
export const InvalidCsrfToken = Schema.TaggedStruct("InvalidCsrfToken", {});

export type InvalidCsrfToken = typeof InvalidCsrfToken.Type;

/** The codes of RFC 6749 s5.2 and RFC 8707 a token request is refused with. */
export const TokenErrorCode = Schema.Literals([
  "invalid_request",
  "invalid_grant",
  "unsupported_grant_type",
  "invalid_target",
]);

/** A token request Quack refuses, as an OAuth error (RFC 6749 s5.2). */
export const TokenRequestRefused = Schema.TaggedStruct("TokenRequestRefused", {
  error: TokenErrorCode,
  error_description: Schema.String,
});

export type TokenRequestRefused = typeof TokenRequestRefused.Type;
