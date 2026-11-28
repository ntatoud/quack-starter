import { NodeCrypto } from "@effect/platform-node";
import { Layer } from "effect";

import { AuthorizationRequests } from "#/modules/identity/application/authorization-requests.ts";
import { Grants } from "#/modules/identity/application/grants.ts";
import { EmailChanges, PendingEmailOfLinks } from "#/modules/identity/application/email-changes.ts";
import { PasswordResets } from "#/modules/identity/application/password-resets.ts";
import { accessTo } from "#/modules/identity/http/access.ts";
import { CsrfTokens } from "#/modules/identity/http/csrf-tokens.ts";
import { GrantsHandlers } from "#/modules/identity/http/grants-handlers.ts";
import { IdentityHandlers } from "#/modules/identity/http/identity-handlers.ts";
import { OAuthHandlers } from "#/modules/identity/http/oauth-handlers.ts";
import { OAuthMetadataRoutes } from "#/modules/identity/http/oauth-metadata.ts";
import { TokenEndpointHeaders } from "#/modules/identity/http/token-endpoint-headers.ts";
import { AiClientDocumentsHttp } from "#/modules/identity/infrastructure/ai-client-documents-http.ts";
import { AiClientHttpClient } from "#/modules/identity/infrastructure/ai-client-http-client.ts";
import { AuthorizationCodeStorePostgres } from "#/modules/identity/infrastructure/authorization-code-store-postgres.ts";
import { GrantStorePostgres } from "#/modules/identity/infrastructure/grant-store-postgres.ts";
import { LinkTokenStorePostgres } from "#/modules/identity/infrastructure/link-token-store-postgres.ts";

export {
  accessTo,
  AiClientHttpClient,
  Grants,
  OAuthMetadataRoutes,
  PendingEmailOfLinks,
  TokenEndpointHeaders,
};

export const IdentityPostgres = Layer.mergeAll(
  AuthorizationCodeStorePostgres,
  GrantStorePostgres,
  LinkTokenStorePostgres,
);

/**
 * The Password Reset and Email Change endpoints. Requires `Users`, `Sessions`, the `Authentication` middleware
 * (`SessionsModule`), and its storage.
 */
export const IdentityModule = IdentityHandlers.pipe(
  Layer.provide([PasswordResets.layer, EmailChanges.layer]),
  Layer.provide([NodeCrypto.layerSecureRandom, NodeCrypto.layerDigest]),
);

/**
 * What AI Clients go through to act for a User, and the Grants the User sees and revokes. Requires the
 * `HttpClient` it fetches their documents with (`AiClientHttpClient`), and its storage, which `IdentityPostgres`
 * holds.
 */
export const AiClientsModule = Layer.mergeAll(OAuthHandlers, GrantsHandlers).pipe(
  Layer.provide([AuthorizationRequests.layer, CsrfTokens.layer]),
  Layer.provideMerge(Grants.layer),
  Layer.provide(AiClientDocumentsHttp),
  Layer.provide([NodeCrypto.layerSecureRandom, NodeCrypto.layerDigest]),
);
