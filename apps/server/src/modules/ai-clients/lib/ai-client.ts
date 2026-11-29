import { AiClientId, grantablePermissions } from "@quack/contracts/grants/grant";
import type { AuthorizationRequestParams } from "@quack/contracts/oauth/authorization-request";
import { AuthorizationRequestRefused } from "@quack/contracts/oauth/oauth-errors";
import type { AuthorizationErrorCode } from "@quack/contracts/oauth/oauth-errors";
import { Effect, Option, Schema } from "effect";

import { grantableOf } from "#/modules/ai-clients/lib/grant.ts";
import type { GrantTerms } from "#/modules/ai-clients/lib/grant.ts";
import { isLoopback, redirectUriMatches } from "#/modules/ai-clients/lib/redirect-uri.ts";

/** The document an AI Client is known by, served at its `client_id` (Client ID Metadata Document). */
const AiClientDocument = Schema.Struct({
  client_id: Schema.String,
  client_name: Schema.NonEmptyString,
  redirect_uris: Schema.NonEmptyArray(Schema.String),
  token_endpoint_auth_method: Schema.optionalKey(Schema.String),
});

function refused(
  error: AuthorizationErrorCode,
  description: string,
  redirectUri?: string,
): AuthorizationRequestRefused {
  return AuthorizationRequestRefused.make({
    error,
    error_description: description,
    ...(redirectUri !== undefined && { redirect_uri: redirectUri }),
  });
}

// What an AI Client that holds a secret uses: one served from a public document cannot keep it.
const sharedSecretMethods = new Set([
  "client_secret_basic",
  "client_secret_post",
  "client_secret_jwt",
]);

// RFC 7636 s4.2: the base64url of a SHA-256, unpadded.
const s256Challenge = /^[A-Za-z0-9_-]{43}$/u;

/** Where an authorization response may go: an https address, or one on the User's machine (RFC 8252 s7.3). */
function isRedirectable(uri: string): boolean {
  const url = URL.parse(uri);

  return (
    url !== null &&
    !uri.includes("#") &&
    (url.protocol === "https:" || (url.protocol === "http:" && isLoopback(url)))
  );
}

export interface AuthorizationServer {
  readonly issuer: string;
  readonly mcpResource: string;
  /** Lets an AI Client run on this machine, such as a local MCP Inspector, serve its document over `http`. */
  readonly allowLoopbackHttpDocuments: boolean;
}

/** The address of the document to fetch, refused before any fetch when it could not be an AI Client's. */
export function aiClientUrlOf(
  documentAddress: string | undefined,
  server: AuthorizationServer,
): Effect.Effect<URL, AuthorizationRequestRefused> {
  if (documentAddress === undefined)
    return Effect.fail(refused("invalid_request", "client_id is missing"));
  const url = URL.parse(documentAddress);

  if (url === null) return Effect.fail(refused("invalid_client", "client_id is not a URL"));
  const isHttps = url.protocol === "https:";

  const isLocalHttp =
    url.protocol === "http:" && server.allowLoopbackHttpDocuments && isLoopback(url);

  if (!isHttps && !isLocalHttp) {
    return Effect.fail(refused("invalid_client", "client_id must be an https URL"));
  }

  if (url.username !== "" || url.password !== "" || documentAddress.includes("#")) {
    return Effect.fail(refused("invalid_client", "client_id must have no credentials or fragment"));
  }

  if (url.pathname === "/") {
    return Effect.fail(refused("invalid_client", "client_id must have a path"));
  }

  if (url.origin === new URL(server.issuer).origin) {
    return Effect.fail(refused("invalid_client", "client_id must not be Quack's own address"));
  }

  return Effect.succeed(url);
}

/** An authorization request Quack has verified: the AI Client's document lists its redirect URI. */
export interface ValidAuthorizationRequest extends GrantTerms {
  readonly aiClient: {
    readonly id: AiClientId;
    readonly host: string;
    readonly name: string;
  };
  readonly redirectHost: string;
  readonly loopbackOnly: boolean;
  readonly codeChallenge: string;
  readonly state: string | undefined;
}

export const checkAuthorizationRequest = Effect.fn(function* checkAuthorizationRequest(
  params: AuthorizationRequestParams,
  {
    clientId,
    fetched,
    server,
  }: {
    readonly clientId: Readonly<URL>;
    readonly fetched: Schema.Json;
    readonly server: AuthorizationServer;
  },
) {
  const document = Schema.decodeUnknownOption(AiClientDocument)(fetched);

  if (Option.isNone(document)) {
    return yield* Effect.fail(
      refused(
        "invalid_client",
        "The AI Client's document must have a client_name and redirect_uris",
      ),
    );
  }

  const { client_id, client_name, redirect_uris, token_endpoint_auth_method } = document.value;

  if (client_id !== params.client_id) {
    return yield* Effect.fail(
      refused("invalid_client", "The AI Client's document is not at its client_id"),
    );
  }

  if (
    token_endpoint_auth_method !== undefined &&
    sharedSecretMethods.has(token_endpoint_auth_method)
  ) {
    return yield* Effect.fail(
      refused("invalid_client", "An AI Client must not authenticate with a secret"),
    );
  }

  const redirectUri = params.redirect_uri;

  if (redirectUri === undefined)
    return yield* Effect.fail(refused("invalid_request", "redirect_uri is missing"));

  if (
    !isRedirectable(redirectUri) ||
    !redirect_uris.some((listed) => redirectUriMatches(listed, redirectUri))
  ) {
    return yield* Effect.fail(
      refused("invalid_request", "redirect_uri is not one of the AI Client's"),
    );
  }

  // Past this point, the redirect URI is the AI Client's: an error may go back to it.
  if (params.response_type !== "code") {
    return yield* Effect.fail(
      refused("unsupported_response_type", "response_type must be code", redirectUri),
    );
  }

  const codeChallenge = params.code_challenge;

  if (
    params.code_challenge_method !== "S256" ||
    codeChallenge === undefined ||
    !s256Challenge.test(codeChallenge)
  ) {
    return yield* Effect.fail(
      refused("invalid_request", "An S256 code_challenge is required", redirectUri),
    );
  }

  const { resource } = params;

  if (resource !== server.mcpResource) {
    return yield* Effect.fail(
      refused("invalid_target", `resource must be ${server.mcpResource}`, redirectUri),
    );
  }

  const permissions = grantableOf((params.scope ?? "").split(" ").filter((name) => name !== ""));

  if (Option.isNone(permissions)) {
    return yield* Effect.fail(
      refused(
        "invalid_scope",
        `scope must name some of: ${grantablePermissions.join(" ")}`,
        redirectUri,
      ),
    );
  }

  return {
    aiClient: { host: clientId.hostname, id: AiClientId.make(client_id), name: client_name },
    aiClientId: AiClientId.make(client_id),
    codeChallenge,
    loopbackOnly: redirect_uris.every((listed) => {
      const url = URL.parse(listed);

      return url !== null && isLoopback(url);
    }),
    permissions: permissions.value,
    redirectHost: new URL(redirectUri).hostname,
    redirectUri,
    resource,
    state: params.state,
  } satisfies ValidAuthorizationRequest;
});
