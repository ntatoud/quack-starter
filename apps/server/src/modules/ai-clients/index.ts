import { NodeCrypto } from "@effect/platform-node";
import { Layer } from "effect";

import { AuthorizationRequests } from "#/modules/ai-clients/lib/authorization-requests.ts";
import { CsrfTokens } from "#/modules/ai-clients/lib/csrf-tokens.ts";
import { Grants } from "#/modules/ai-clients/lib/grants.ts";
import { GrantsHandlers } from "#/modules/ai-clients/lib/grants-handlers.ts";
import { OAuthHandlers } from "#/modules/ai-clients/lib/oauth-handlers.ts";

export { accessTo } from "#/modules/ai-clients/lib/access.ts";

export { AiClientHttpClient } from "#/modules/ai-clients/lib/ai-client-http-client.ts";

/** What `/api/mcp` asks of the Grants: who an access token acts for. */
export { Grants } from "#/modules/ai-clients/lib/grants.ts";

export { OAuthMetadataRoutes } from "#/modules/ai-clients/lib/oauth-metadata.ts";

export { TokenEndpointHeaders } from "#/modules/ai-clients/lib/token-endpoint-headers.ts";

/**
 * What AI Clients go through to act for a User, and the Grants the User sees and revokes; `Grants` too, which
 * `/api/mcp` asks. Requires `Users`, the `Authentication` middleware (`SessionsModule`), the database, and the
 * `HttpClient` it fetches the AI Clients' documents with (`AiClientHttpClient`).
 */
export const AiClientsModule = Layer.mergeAll(OAuthHandlers, GrantsHandlers).pipe(
  Layer.provide([AuthorizationRequests.layer, CsrfTokens.layer]),
  Layer.provideMerge(Grants.layer),
  Layer.provide([NodeCrypto.layerSecureRandom, NodeCrypto.layerDigest]),
);
