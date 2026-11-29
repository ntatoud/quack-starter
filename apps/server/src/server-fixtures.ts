import { ConfigProvider, Effect, Layer, Schema } from "effect";
import { HttpClient, HttpClientResponse, HttpRouter, HttpServer } from "effect/http";
import { assert, onTestFinished } from "vite-plus/test";
import { MailerMemory } from "#/modules/mail/index.ts";
import { TestDatabase } from "#/modules/testing/index.ts";
import { Routes } from "#/server.ts";

const Storage = MailerMemory.pipe(Layer.provideMerge(TestDatabase));

// Another origin than the one of the requests below: the documents must not take theirs from `Host`.
const Config = ConfigProvider.layer(
  ConfigProvider.fromUnknown({ PUBLIC_URL: "https://quack.test" }),
);

/** The URLs Quack fetched, each answered with its document in `documents`, or one that matches none. */
const fetched: string[] = [];

const claudeClientId = "https://claude.example.com/oauth/client.json";

const claudeRedirectUri = "https://claude.example.com/api/mcp/auth_callback";

const documents = new Map<string, Schema.Json>([
  [
    claudeClientId,
    {
      client_id: claudeClientId,
      client_name: "Claude",
      redirect_uris: [claudeRedirectUri],
      token_endpoint_auth_method: "none",
    },
  ],
]);

const RecordingHttpClient = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.sync(() => {
      fetched.push(request.url);

      return HttpClientResponse.fromWeb(request, Response.json(documents.get(request.url) ?? {}));
    }),
  ),
);

/** The body of `response`, decoded by `schema`: a body of another shape fails the test where it is read. */
async function jsonAs<Decoded extends Schema.Decoder<unknown>>(
  response: Response,
  schema: Decoded,
): Promise<Decoded["Type"]> {
  const body: unknown = await response.json();

  assert(Schema.is(schema)(body), "the body has the shape the test expects");

  return body;
}

const WithId = Schema.Struct({ id: Schema.String });

interface App {
  readonly handler: (request: Request) => Promise<Response>;
  readonly dispose: () => Promise<void>;
}

function makeApp(): App {
  return HttpRouter.toWebHandler(
    Routes.pipe(Layer.provide([HttpServer.layerServices, Storage, Config, RecordingHttpClient])),
  );
}

let current: App | null = null;

/** The app of the running test, on a database of its own: the first request builds it, the end of the test disposes it. */
async function handler(request: Request): Promise<Response> {
  if (current === null) {
    const app = makeApp();
    current = app;
    onTestFinished(async () => {
      current = null;
      await app.dispose();
    });
  }

  return await current.handler(request);
}

async function get(path: string): Promise<Response> {
  return await handler(new Request(new URL(path, "http://api.test")));
}

function attempt(path: "/api/sign-up" | "/api/sign-in") {
  return async (
    email: string,
    { from, password = "correct horse battery staple", timeZone = "Europe/Paris" }: Attempt = {},
  ): Promise<Response> => {
    const headers = new Headers({ "content-type": "application/json" });

    if (from !== undefined) headers.set("x-forwarded-for", from);

    return await handler(
      new Request(new URL(path, "http://api.test"), {
        body: JSON.stringify({ email, password, timeZone }),
        headers,
        method: "POST",
      }),
    );
  };
}

interface Attempt {
  readonly from?: string;
  readonly password?: string;
  readonly timeZone?: string;
}

const signUp = attempt("/api/sign-up");

/** The `name=value` of the first cookie the response sets, as a request sends it back. */
function cookieOf({ headers }: Response): string {
  return headers.getSetCookie()[0]?.split(";")[0] ?? "";
}

async function sessionCookieOf(email: string, from: string): Promise<string> {
  return cookieOf(await signUp(email, { from }));
}

// A stateless request (MCP 2026-07-28) says what initialize used to: the version it speaks, as its header
// does, and what its AI Client can do.
const statelessMeta = {
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
};

async function mcpCall(headers: Readonly<Record<string, string>> = {}): Promise<Response> {
  return await handler(
    new Request("http://api.test/api/mcp", {
      body: JSON.stringify({
        id: 1,
        jsonrpc: "2.0",
        method: "tools/list",
        params: { _meta: statelessMeta },
      }),
      headers: {
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
        "mcp-method": "tools/list",
        "mcp-protocol-version": "2026-07-28",
        ...headers,
      },
      method: "POST",
    }),
  );
}

export {
  Storage,
  Config,
  fetched,
  claudeClientId,
  claudeRedirectUri,
  RecordingHttpClient,
  jsonAs,
  WithId,
  handler,
  get,
  attempt,
  signUp,
  cookieOf,
  sessionCookieOf,
  statelessMeta,
  mcpCall,
};

export type { App, Attempt };
