import { Api } from "@quack/contracts/api";
import { Authentication } from "@quack/contracts/identity/authentication";
import { Context, Effect, Layer, Record, Schema, Scope } from "effect";
import { McpServer, Toolkit } from "effect/ai";
import type { Tool } from "effect/ai";
import { HttpClient, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiBuilder, HttpApiClient, HttpApiMiddleware } from "effect/http-api";

import { accessTo, McpCaller } from "#/modules/permissions/index.ts";
import { endpointsByTool } from "#/modules/mcp/lib/derive-tools.ts";
import { failureMessage } from "#/modules/mcp/lib/failure-message.ts";
import type { DerivedTool, EndpointRequest, ToolSuccess } from "#/modules/mcp/lib/derive-tools.ts";

type Endpoint = (request: EndpointRequest) => Effect.Effect<Schema.Json, unknown>;

function isEndpoint(value: unknown): value is Endpoint {
  return typeof value === "function";
}

// The client is typed by the `Api`, which a toolkit built at runtime cannot index by the names its tools carry.
function endpointOf(client: object, group: string, endpoint: string): Endpoint | undefined {
  const members: unknown = Reflect.get(client, group);

  if (typeof members !== "object" || members === null) return undefined;
  const found: unknown = Reflect.get(members, endpoint);

  if (!isEndpoint(found)) return undefined;

  return found;
}

/**
 * A client of the `Api` that calls its handlers in this fiber, with no network between: the McpCaller
 * of the MCP request reaches `Authentication` through the context.
 */
const inProcessClient = Effect.gen(function* inProcessClient() {
  // A router of its own: `HttpRouter.toHttpEffect` would reuse the server's, built already, and declare
  // every route of the `Api` twice.
  const freshRouter = Layer.fresh(HttpRouter.layer);

  const router = yield* Layer.build(
    HttpApiBuilder.layer(Api).pipe(Layer.provideMerge(freshRouter)),
  );

  const handle = Context.get(router, HttpRouter.HttpRouter).asHttpEffect();
  const scope = yield* Effect.scope;

  const httpClient = HttpClient.make((request) => {
    const requestScope = Scope.forkUnsafe(scope);

    return handle.pipe(
      Effect.map((response) => HttpServerResponse.toClientResponse(response, { request })),
      Effect.provideService(
        HttpServerRequest.HttpServerRequest,
        HttpServerRequest.fromClientRequest(request),
      ),
      Effect.provideService(Scope.Scope, requestScope),
      Effect.orDie,
      Effect.onExit((exit) => Scope.close(requestScope, exit)),
    );
  });

  const client = yield* HttpApiClient.makeWith(Api, {
    baseUrl: "http://in-process",
    httpClient,
  }).pipe(
    // The caller travels in the context, so the request carries no credential.
    Effect.provide(
      HttpApiMiddleware.layerClient(Authentication, ({ next, request }) => next(request)),
    ),
  );

  return client;
});

const isToolInput = Schema.is(Schema.Record(Schema.String, Schema.Json));

function callEndpoint(
  client: Effect.Success<typeof inProcessClient>,
  { group, endpoint, errors, toRequest, toResult }: DerivedTool,
) {
  const found = endpointOf(client, group.identifier, endpoint.identifier);
  const isDeclared = Schema.is(Schema.Union(errors));
  const isTagged = Schema.is(Schema.Struct({ _tag: Schema.String }));

  // The toolkit decodes the arguments against the tool's parameters before it calls a handler, which its
  // types, built at runtime, cannot say.
  return (
    args: unknown,
  ): Effect.Effect<ToolSuccess, { readonly _tag: string; readonly message: string }> =>
    Effect.fromNullishOr(found).pipe(
      Effect.orDie,
      Effect.flatMap((call) => {
        if (!isToolInput(args)) {
          return Effect.die("A tool was called with arguments that are no record.");
        }

        return call(toRequest(args));
      }),
      // Every error an endpoint declares, its middleware's included, is a `Schema.TaggedStruct`.
      Effect.matchEffect({
        onFailure: (failure) => {
          if (!isDeclared(failure) || !isTagged(failure)) return Effect.die(failure);

          return Effect.fail({ _tag: failure._tag, message: failureMessage(failure) });
        },
        onSuccess: (result) => Effect.succeed(toResult(result)),
      }),
    );
}

/**
 * Lists a tool the caller's Grant opens, or could open once the User approves more: an AI Client calls only
 * the tools it sees, and the 403 of a call it lacks the Permission for is what leads it to step up.
 */
function visibleToCaller(tools: readonly DerivedTool[]): McpServer.Middleware<{
  provides: never;
  error: never;
  requires: McpCaller;
  layerError: never;
  layerRequires: never;
}> {
  const endpoints = endpointsByTool(tools);

  return McpServer.visibility(({ target }) =>
    Effect.gen(function* runVisibleToCaller() {
      const endpoint = endpoints.get(target);

      if (endpoint === undefined) return false;
      const caller = yield* McpCaller;

      return (yield* accessTo(endpoint, caller))._tag !== "Refused";
    }),
  );
}

// The toolkit is built at runtime, so its types say nothing: the services it needs are those of the client.
function register(
  tools: readonly DerivedTool[],
): Effect.Effect<void, never, McpServer.McpServer | Effect.Services<typeof inProcessClient>> {
  return Effect.gen(function* runRegister() {
    const client = yield* inProcessClient;
    const toolkit = Toolkit.make(...tools.map(({ tool }) => tool));

    const handlers: Toolkit.HandlersFrom<Record<string, Tool.Any>> = Record.fromEntries(
      tools.map((tool): [string, ReturnType<typeof callEndpoint>] => [
        tool.tool.name,
        callEndpoint(client, tool),
      ]),
    );

    yield* McpServer.registerToolkit(toolkit).pipe(Effect.provide(toolkit.toLayer(handlers)));
  });
}

/** Each tool calls its endpoint as the McpCaller of the MCP request: a middleware outside must provide it. */
export function contractTools(
  tools: readonly DerivedTool[],
): Layer.Layer<
  never,
  never,
  | Exclude<Effect.Services<ReturnType<typeof register>>, Scope.Scope>
  | Layer.Services<ReturnType<typeof visibleToCaller>["layer"]>
> {
  return Layer.effectDiscard(register(tools)).pipe(Layer.provide(visibleToCaller(tools).layer));
}
