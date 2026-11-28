import * as NodeHttp from "node:http";

import { NodeHttpServer } from "@effect/platform-node";
import { Api, API_PREFIX } from "@quack/contracts/api";
import { Effect, Layer } from "effect";
import { HttpRouter } from "effect/http";
import { HttpApiBuilder, HttpApiScalar } from "effect/http-api";

import { ServerConfig } from "#/config.ts";
import { McpEndpoint } from "#/modules/mcp/index.ts";
import {
  AiClientsModule,
  OAuthMetadataRoutes,
  TokenEndpointHeaders,
} from "#/modules/ai-clients/index.ts";
import { EmailChangeModule, PendingEmailOfLinks } from "#/modules/email-change/index.ts";
import { IdentityModule } from "#/modules/identity/index.ts";
import { LinkTokens } from "#/modules/link-tokens/index.ts";
import { PasswordResetModule } from "#/modules/password-reset/index.ts";
import { Sessions, SessionsModule } from "#/modules/sessions/index.ts";
import { SystemModule } from "#/modules/system/index.ts";
import { TodosModule } from "#/modules/todos/index.ts";
import { Users, UsersModule } from "#/modules/users/index.ts";

// One instance of the handlers serves both the HTTP API and the tools, which call it in process.
const ApiHandlers = Layer.mergeAll(
  SystemModule,
  TodosModule,
  UsersModule,
  AiClientsModule,
  PasswordResetModule,
  IdentityModule,
  EmailChangeModule,
).pipe(
  Layer.provideMerge(SessionsModule),
  Layer.provide(PendingEmailOfLinks),
  Layer.provide(LinkTokens.layer),
  Layer.provideMerge(Sessions.layer),
  Layer.provideMerge(Users.layer),
);

const ApiRoutes = HttpApiBuilder.layer(Api, { openapiPath: `${API_PREFIX}/openapi.json` }).pipe(
  Layer.provide(ApiHandlers),
);

const McpRoutes = McpEndpoint.pipe(Layer.provide(ApiHandlers));

const DocsRoute = HttpApiScalar.layer(Api, { path: `${API_PREFIX}/docs` });

export const Routes = Layer.mergeAll(
  ApiRoutes,
  DocsRoute,
  OAuthMetadataRoutes,
  TokenEndpointHeaders,
  McpRoutes,
);

const Server = Layer.unwrap(
  Effect.gen(function* () {
    const port = yield* ServerConfig.port;

    return NodeHttpServer.layer(NodeHttp.createServer, { port });
  }),
);

export const ServerLayer = HttpRouter.serve(Routes).pipe(Layer.provide(Server));
