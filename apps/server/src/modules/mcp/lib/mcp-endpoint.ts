import { brand } from "@quack/brand/brand";
import { Api, MCP_PATH } from "@quack/contracts/api";
import type { Permission } from "@quack/contracts/permission";
import { Effect, Layer, Option, Redacted } from "effect";
import { McpProtocol, McpSchema, McpServer } from "effect/ai";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { Headers } from "effect/http";
import type { HttpApiEndpoint } from "effect/http-api";

import { ServerConfig } from "#/config.ts";
import { Grants } from "#/modules/ai-clients/index.ts";
import { accessTo, McpCaller } from "#/modules/permissions/index.ts";
import type { Caller } from "#/modules/permissions/index.ts";
import { contractTools } from "#/modules/mcp/lib/contract-tools.ts";
import { deriveTools, endpointsByTool } from "#/modules/mcp/lib/derive-tools.ts";

const instructions = `${brand.name} manages the Todos of the User who connected you. Call todos_list first.`;

// RFC 6750 s2.1: the scheme is case-insensitive.
const bearer = /^Bearer +(?<token>\S+)$/iu;

function callerOf(
  grants: Grants["Service"],
  authorization: string | undefined,
): Effect.Effect<Option.Option<Caller>> {
  const { token } = bearer.exec(authorization ?? "")?.groups ?? {};

  if (token === undefined) return Effect.succeedNone;

  return grants.authenticate(Redacted.make(token)).pipe(Effect.option);
}

/**
 * What a `tools/call` must ask the User for before the caller may make it, read from its `Mcp-Name` header
 * (MCP 2026-07-28). A tool no endpoint stands for is left to the MCP server to refuse.
 */
function stepUpOf(
  endpoints: ReadonlyMap<string, HttpApiEndpoint.Top>,
  headers: Headers.Headers,
  caller: Caller,
): Effect.Effect<Option.Option<readonly Permission[]>> {
  const name = headers["mcp-name"];

  if (headers["mcp-method"] !== "tools/call" || name === undefined) return Effect.succeedNone;

  const endpoint = endpoints.get(McpServer.decodeNameHeader(name) ?? "");

  if (endpoint === undefined) return Effect.succeedNone;

  return Effect.map(accessTo(endpoint, caller), (access) => {
    if (access._tag !== "StepUp") return Option.none();

    return Option.some(access.scope);
  });
}

// RFC 6750 s3: a request with no token gets no error code; one whose token opens nothing, invalid_token.
function noGrantParams(header: string | undefined): readonly string[] {
  if (header === undefined) return [];

  return ['error="invalid_token"'];
}

/** Asks `Grants` once, when its Layer is built, and answers a refused request itself. */
type GrantMiddleware = HttpRouter.Middleware<{
  provides: never;
  handles: never;
  error: never;
  requires: never;
  layerError: never;
  layerRequires: Grants;
}>;

/**
 * Lets through to the MCP server only a request from no origin or the public one, carrying the access
 * token of an active Grant that holds the Permission of the tool it calls. Anything else gets its answer
 * over HTTP, before any JSON-RPC.
 */
function accessToken(
  publicOrigin: string,
  endpoints: ReadonlyMap<string, HttpApiEndpoint.Top>,
): GrantMiddleware {
  const resourceMetadata = `resource_metadata="${publicOrigin}/.well-known/oauth-protected-resource${MCP_PATH}"`;

  function challenge(
    status: 401 | 403,
    ...params: readonly string[]
  ): HttpServerResponse.HttpServerResponse {
    return HttpServerResponse.empty({
      headers: { "www-authenticate": `Bearer ${[...params, resourceMetadata].join(", ")}` },
      status,
    });
  }

  return HttpRouter.middleware(
    Effect.gen(function* readBearerToken() {
      const grants = yield* Grants;

      return (toMcpServer) =>
        Effect.gen(function* readAccessToken() {
          const { headers } = yield* HttpServerRequest.HttpServerRequest;
          const { authorization, origin } = headers;

          // A page of another origin is refused before anything else: a browser sends its Origin (DNS rebinding).
          if (origin !== undefined && origin !== publicOrigin) {
            return HttpServerResponse.empty({ status: 403 });
          }

          const caller = yield* callerOf(grants, authorization);

          if (Option.isNone(caller)) return challenge(401, ...noGrantParams(authorization));

          const scope = yield* stepUpOf(endpoints, headers, caller.value);

          if (Option.isNone(scope)) return yield* toMcpServer;

          return challenge(403, 'error="insufficient_scope"', `scope="${scope.value.join(" ")}"`);
        });
    }),
  );
}

/**
 * Runs each MCP request as the McpCaller of the Grant whose token it carries, reading the token again: the
 * tools are not `registrations` of the transport (see below), whose request services only MCP middleware meets.
 */
const asGrantCaller = McpServer.middleware<{ provides: McpCaller }>()(
  Effect.gen(function* asGrantCaller() {
    const grants = yield* Grants;

    return (
      effect,
      { headers: { authorization } },
    ): Effect.Effect<McpServer.MiddlewareSuccess, McpSchema.McpErrorBase> =>
      // The token passed `accessToken` an instant ago: only a Grant that ended since finds no caller.
      Effect.flatMap(
        callerOf(grants, authorization),
        Option.match({
          onNone: () =>
            Effect.fail(
              new McpSchema.InvalidRequest({ message: "The access token opens no Grant." }),
            ),
          onSome: (caller) => Effect.provideService(effect, McpCaller, caller),
        }),
      );
  }),
);

export const McpEndpoint = Layer.unwrap(
  Effect.gen(function* McpEndpoint() {
    const publicOrigin = yield* ServerConfig.publicOrigin;
    const tools = yield* deriveTools(Api);
    const endpoints = endpointsByTool(tools);

    const transport = McpServer.layerHttp({
      // The middleware answers another origin first; the server, which refuses any origin it is not
      // told of, must still let the public one through.
      allowedOrigins: [publicOrigin],
      instructions,
      name: brand.name,
      path: MCP_PATH,
      protocols: [McpProtocol.v2026_07_28],
      version: "1.0.0",
    }).pipe(Layer.provide(accessToken(publicOrigin, endpoints).layer));

    // The tools are built outside the scope of `accessToken`, which would otherwise also wrap the routes of
    // the `Api` they call in process, and challenge each call for a token it does not carry.
    return contractTools(tools).pipe(
      Layer.provide(asGrantCaller.layer),
      Layer.provideMerge(transport),
    );
  }),
);
