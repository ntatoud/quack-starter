import { grantablePermissions } from "@quack/contracts/grants/grant";
import { Api, MCP_PATH } from "@quack/contracts/api";
import { Effect } from "effect";
import { HttpMiddleware, HttpRouter, HttpServerResponse } from "effect/http";

import { ServerConfig } from "#/config.ts";
import { basicPermissions } from "#/modules/ai-clients/lib/grant.ts";

// AI Clients read them from any origin, a browser among them, and they hold nothing of a User's.
const readableByAnyOrigin = HttpMiddleware.cors({ allowedMethods: ["GET"] });

type WellKnownDocument = Readonly<Record<string, string | boolean | readonly string[]>>;

function wellKnownDocument(path: `/${string}`, body: WellKnownDocument): HttpRouter.Route[] {
  const respond = readableByAnyOrigin(Effect.succeed(HttpServerResponse.jsonUnsafe(body)));

  return [HttpRouter.route("GET", path, respond), HttpRouter.route("OPTIONS", path, respond)];
}

/**
 * The documents AI Clients discover Quack by (RFC 8414 and RFC 9728), at the root of the public origin,
 * where an AI Client looks for them from the issuer and the resource.
 */
export const OAuthMetadataRoutes = HttpRouter.addAll(
  Effect.gen(function* OAuthMetadataRoutes() {
    const publicOrigin = yield* ServerConfig.publicOrigin;

    return [
      ...wellKnownDocument("/.well-known/oauth-authorization-server", {
        authorization_endpoint: `${publicOrigin}/oauth/authorize`,
        authorization_response_iss_parameter_supported: true,
        client_id_metadata_document_supported: true,
        code_challenge_methods_supported: ["S256"],
        grant_types_supported: ["authorization_code", "refresh_token"],
        issuer: publicOrigin,
        response_types_supported: ["code"],
        scopes_supported: grantablePermissions,
        token_endpoint: `${publicOrigin}${Api.groups.oauth.endpoints.token.path}`,
        token_endpoint_auth_methods_supported: ["none"],
      }),
      ...wellKnownDocument(`/.well-known/oauth-protected-resource${MCP_PATH}`, {
        authorization_servers: [publicOrigin],
        bearer_methods_supported: ["header"],
        resource: `${publicOrigin}${MCP_PATH}`,
        scopes_supported: basicPermissions,
      }),
    ];
  }),
);
