import { ConfigProvider, Effect, Layer, Redacted, Schema } from "effect";
import { HttpClient, HttpClientResponse, HttpRouter, HttpServer, UrlParams } from "effect/http";
import { assert, describe, expect, it, onTestFinished, vi } from "vite-plus/test";

import { Email } from "@quack/contracts/identity/user";

import { MailerMemory } from "#/modules/mail/index.ts";
import { aUser, knownPassword, TestDatabase } from "#/modules/testing/index.ts";
import { Routes } from "#/server.ts";

vi.setConfig({ testTimeout: 5000 });

// Typed `unknown`: an asymmetric matcher is `any`, which an object of expected fields would take unchecked.
const aString: unknown = expect.any(String);
const aNumber: unknown = expect.any(Number);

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

// With the other fields kept: the test compares the whole body.
const WithCreatedAt = Schema.StructWithRest(Schema.Struct({ createdAt: Schema.String }), [
  Schema.Record(Schema.String, Schema.Unknown),
]);

const WithRetryAfter = Schema.StructWithRest(Schema.Struct({ retryAfter: Schema.Finite }), [
  Schema.Record(Schema.String, Schema.Unknown),
]);

const AccessToken = Schema.Struct({ access_token: Schema.String });

const Tokens = Schema.Struct({ access_token: Schema.String, refresh_token: Schema.String });

const AuthorizationCheck = Schema.Struct({
  csrfToken: Schema.String,
  permissions: Schema.Array(Schema.String),
});

const Approval = Schema.Struct({ redirectTo: Schema.String });

const UsersPage = Schema.Struct({
  items: Schema.Array(Schema.Struct({ status: Schema.String })),
  total: Schema.Finite,
});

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
  ) => {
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

const OpenApiDocument = Schema.Struct({
  components: Schema.Struct({ securitySchemes: Schema.Record(Schema.String, Schema.Json) }),
  paths: Schema.Record(
    Schema.String,
    Schema.Record(
      Schema.String,
      Schema.Struct({ security: Schema.optional(Schema.Array(Schema.Json)) }),
    ),
  ),
});

const isOpenApiDocument = Schema.is(OpenApiDocument);

async function openApiOf(response: Response): Promise<typeof OpenApiDocument.Type> {
  const body: unknown = await response.json();

  assert(isOpenApiDocument(body), "the response is an OpenAPI document");

  return body;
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

async function sessionCookieOf(email: string, from: string) {
  return cookieOf(await signUp(email, { from }));
}

async function signedUpUser(
  email: string,
): Promise<{ readonly cookie: string; readonly user: { readonly id: string } }> {
  const response = await signUp(email);

  return { cookie: cookieOf(response), user: await jsonAs(response, WithId) };
}

async function openApiDocument(): Promise<typeof OpenApiDocument.Type> {
  return await openApiOf(await get("/api/openapi.json"));
}

const signIn = attempt("/api/sign-in");

async function askForPasswordReset(email: string, from: string) {
  return await handler(
    new Request("http://api.test/api/password-reset", {
      body: JSON.stringify({ email }),
      headers: { "content-type": "application/json", "x-forwarded-for": from },
      method: "POST",
    }),
  );
}

// A stateless request (MCP 2026-07-28) says what initialize used to: the version it speaks, as its header
// does, and what its AI Client can do.
const statelessMeta = {
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
};

async function mcpCall(headers: Record<string, string> = {}) {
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

describe("server routes", () => {
  it("serves the todos of the Current User under /api: the Session of a sign-up opens them", async () => {
    expect.hasAssertions();

    const { cookie, user } = await signedUpUser("barbara@example.com");

    const created = await handler(
      new Request("http://api.test/api/todos", {
        body: JSON.stringify({ title: "Ship it" }),
        headers: { "content-type": "application/json", cookie },
        method: "POST",
      }),
    );

    expect(created.status).toBe(200);
    const todo = await created.json();
    expect(todo).toMatchObject({ ownerId: user.id, title: "Ship it" });

    const listed = await handler(new Request("http://api.test/api/todos", { headers: { cookie } }));
    expect(listed.status).toBe(200);
    await expect(listed.json()).resolves.toStrictEqual([todo]);
  });

  it("answers 404 TodoNotFound to a user who completes a Todo of another Owner, though they may write Todos", async () => {
    expect.hasAssertions();

    const owner = await sessionCookieOf("dorothy@example.com", "203.0.113.60");
    const other = await sessionCookieOf("radia@example.com", "203.0.113.60");

    const created = await handler(
      new Request("http://api.test/api/todos", {
        body: JSON.stringify({ title: "Mine" }),
        headers: { "content-type": "application/json", cookie: owner },
        method: "POST",
      }),
    );

    const { id } = await jsonAs(created, WithId);

    const response = await handler(
      new Request(`http://api.test/api/todos/${id}/complete`, {
        headers: { cookie: other },
        method: "POST",
      }),
    );

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ _tag: "TodoNotFound" });
  });

  it("answers /api/todos with 401 Unauthenticated when the request has no session cookie", async () => {
    expect.hasAssertions();

    const response = await get("/api/todos");

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toStrictEqual({ _tag: "Unauthenticated" });
  });

  it("clears the session cookie of a request to /api/todos whose cookie opens no Session", async () => {
    expect.hasAssertions();

    const response = await handler(
      new Request("http://api.test/api/todos", {
        headers: { cookie: "session=not-a-session-the-server-opened" },
      }),
    );

    expect(response.status).toBe(401);
    expect(response.headers.getSetCookie()).toStrictEqual([
      expect.stringMatching(/^session=; .*Max-Age=0/u),
    ]);
  });

  it("answers /api/users with 403 Forbidden to a user, before it reads the query", async () => {
    expect.hasAssertions();

    const signedUp = await signUp("katherine@example.com", { from: "203.0.113.50" });
    const cookie = cookieOf(signedUp);

    const responses = await Promise.all(
      ["", "?pageSize=0"].map(
        async (search) =>
          await handler(new Request(`http://api.test/api/users${search}`, { headers: { cookie } })),
      ),
    );

    expect(responses.map((response) => response.status)).toStrictEqual([403, 403]);
    await expect(
      Promise.all(responses.map(async (response) => await response.json())),
    ).resolves.toStrictEqual([
      { _tag: "Forbidden", permission: "users:list" },
      { _tag: "Forbidden", permission: "users:list" },
    ]);
  });

  it("serves the health check under /api", async () => {
    expect.hasAssertions();

    await expect(get("/api/health")).resolves.toHaveProperty("status", 204);
  });

  it("serves the OpenAPI document under /api, with the paths as they are served", async () => {
    expect.hasAssertions();

    const response = await get("/api/openapi.json");

    expect(response.status).toBe(200);
    const { paths } = await openApiOf(response);
    expect(Object.keys(paths)).toContain("/api/todos");
  });

  it("describes the session cookie as the security scheme of /api/me, of the todos and of the users, and of no public endpoint", async () => {
    expect.hasAssertions();

    const openapi = await openApiDocument();

    expect(openapi.components.securitySchemes).toStrictEqual({
      session: { in: "cookie", name: "session", type: "apiKey" },
    });

    function securityOf(path: string, method: string) {
      return openapi.paths[path]?.[method]?.security;
    }

    const protectedEndpoints = [
      ["/api/me", "get"],
      ["/api/todos", "get"],
      ["/api/todos", "post"],
      ["/api/todos/{id}/complete", "post"],
      ["/api/todos/{id}", "delete"],
      ["/api/users", "get"],
    ] as const;

    for (const [path, method] of protectedEndpoints) {
      expect(securityOf(path, method)).toStrictEqual([{ session: [] }]);
    }

    const publicEndpoints = [
      ["/api/sign-up", "post"],
      ["/api/sign-out", "post"],
    ] as const;

    for (const [path, method] of publicEndpoints) {
      expect([securityOf(path, method)].flat()).not.toContainEqual({ session: [] });
    }
  });

  it("signs a visitor up, then answers /api/me to the session cookie it set", async () => {
    expect.hasAssertions();

    const response = await signUp("Ada@Example.com");
    expect(response.status).toBe(200);
    const user = await jsonAs(response, WithCreatedAt);
    expect(user).toStrictEqual({
      createdAt: aString,
      email: "ada@example.com",
      id: aString,
      lastSignInAt: user.createdAt,
      onboardedAt: null,
      profile: null,
      role: "user",
      status: "active",
      timeZone: "Europe/Paris",
    });

    const me = await handler(
      new Request("http://api.test/api/me", { headers: { cookie: cookieOf(response) } }),
    );

    expect(me.status).toBe(200);
    await expect(me.json()).resolves.toStrictEqual({ ...user, pendingEmail: null });
  });

  it("signs in a request that carries a valid session cookie: opens a new Session, and leaves the other open", async () => {
    expect.hasAssertions();

    const signedUp = await signUp("frances@example.com");
    const atSignUp = cookieOf(signedUp);

    const response = await handler(
      new Request("http://api.test/api/sign-in", {
        body: JSON.stringify({
          email: "frances@example.com",
          password: "correct horse battery staple",
        }),
        headers: { "content-type": "application/json", cookie: atSignUp },
        method: "POST",
      }),
    );

    expect(response.status).toBe(200);
    const atSignIn = cookieOf(response);
    expect(atSignIn).toMatch(/^session=[A-Za-z0-9_-]{43}$/u);
    expect(atSignIn).not.toBe(atSignUp);

    const answers = await Promise.all(
      [atSignUp, atSignIn].map(
        async (cookie) =>
          await handler(new Request("http://api.test/api/me", { headers: { cookie } })),
      ),
    );

    expect(answers.map((me) => me.status)).toStrictEqual([200, 200]);
  });

  it("signs out the Session of the cookie: revokes it, and clears the cookie", async () => {
    expect.hasAssertions();

    const signedUp = await signUp("mary@example.com");
    const cookie = cookieOf(signedUp);

    async function me() {
      return await handler(new Request("http://api.test/api/me", { headers: { cookie } }));
    }

    await expect(me()).resolves.toHaveProperty("status", 200);

    const response = await handler(
      new Request("http://api.test/api/sign-out", { headers: { cookie }, method: "POST" }),
    );

    expect(response.status).toBe(204);
    expect(response.headers.getSetCookie()).toStrictEqual([
      expect.stringMatching(/^session=; .*Max-Age=0/u),
    ]);
    await expect(me()).resolves.toHaveProperty("status", 401);
  });

  it("signs out a cookie that opens no Session: succeeds, and clears the cookie", async () => {
    expect.hasAssertions();

    const responses = await Promise.all(
      ["session=not-a-session-the-server-opened", "session="].map(
        async (cookie) =>
          await handler(
            new Request("http://api.test/api/sign-out", { headers: { cookie }, method: "POST" }),
          ),
      ),
    );

    expect(responses.map((response) => response.status)).toStrictEqual([204, 204]);
  });

  it("answers /api/me with 401 Unauthenticated when the request has no session cookie", async () => {
    expect.hasAssertions();

    const response = await get("/api/me");

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toStrictEqual({ _tag: "Unauthenticated" });
  });

  it("answers a sign-up with 409 EmailAlreadyTaken when a User has this email", async () => {
    expect.hasAssertions();

    await signUp("grace@example.com");

    const response = await signUp("grace@example.com");

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toStrictEqual({ _tag: "EmailAlreadyTaken" });
  });

  it("answers a sign-up with 400 when its time zone is no IANA name", async () => {
    expect.hasAssertions();

    const statuses = await Promise.all(
      ["Mars/Olympus_Mons", "+01:00", ""].map(async (timeZone, index) => {
        const { status } = await signUp(`zoneless-${index}@example.com`, { timeZone });

        return status;
      }),
    );

    expect(statuses).toStrictEqual([400, 400, 400]);
  });

  it("answers the 21st Password Reset asked from an address with 429, whatever the emails", async () => {
    expect.hasAssertions();

    const asked = await Promise.all(
      Array.from(
        { length: 20 },
        async (_item, visitor) =>
          await askForPasswordReset(`forgetful-${visitor}@example.com`, "203.0.113.90"),
      ),
    );

    expect(asked.map((response) => response.status)).toStrictEqual(
      Array.from({ length: 20 }, () => 202),
    );
    await expect(
      askForPasswordReset("forgetful-20@example.com", "203.0.113.90"),
    ).resolves.toHaveProperty("status", 429);
    await expect(
      askForPasswordReset("forgetful-20@example.com", "203.0.113.91"),
    ).resolves.toHaveProperty("status", 202);
  });

  it("answers the 11th sign-up of an address with 429 TooManyAttempts, and tells the addresses apart by X-Forwarded-For", async () => {
    expect.hasAssertions();

    const signedUp = await Promise.all(
      Array.from(
        { length: 10 },
        async (_item, visitor) =>
          await signUp(`visitor-${visitor}@example.com`, { from: "203.0.113.7" }),
      ),
    );

    expect(signedUp.map((response) => response.status)).toStrictEqual(
      Array.from({ length: 10 }, () => 200),
    );

    const refused = await signUp("visitor-10@example.com", { from: "203.0.113.7" });
    const fromAnotherAddress = await signUp("visitor-10@example.com", { from: "203.0.113.8" });

    const body = await jsonAs(refused, WithRetryAfter);

    expect({
      body,
      fromAnotherAddress: fromAnotherAddress.status,
      setCookie: refused.headers.getSetCookie(),
      status: refused.status,
    }).toStrictEqual({
      body: { _tag: "TooManyAttempts", retryAfter: aNumber },
      fromAnotherAddress: 200,
      setCookie: [],
      status: 429,
    });
    expect(body.retryAfter).toBeGreaterThan(3500);
    expect(body.retryAfter).toBeLessThanOrEqual(3600);
  });

  it("answers a sign-in with 429 TooManyAttempts after 5 failures on the email, from any address", async () => {
    expect.hasAssertions();

    await signUp("hedy@example.com", { from: "203.0.113.20" });

    const failed = await Promise.all(
      Array.from(
        { length: 5 },
        async (_item, failure) =>
          await signIn("hedy@example.com", {
            from: `203.0.113.${21 + failure}`,
            password: "not the password of hedy",
          }),
      ),
    );

    expect(failed.map((response) => response.status)).toStrictEqual([401, 401, 401, 401, 401]);

    const response = await signIn("hedy@example.com", { from: "203.0.113.30" });

    expect(response.status).toBe(429);
    const body = await jsonAs(response, WithRetryAfter);
    expect(body).toStrictEqual({ _tag: "TooManyAttempts", retryAfter: aNumber });
    expect(body.retryAfter).toBeGreaterThan(800);
    expect(body.retryAfter).toBeLessThanOrEqual(900);
  });

  it("lets 5 of the sign-ins that fail at once on an email through, and refuses the others", async () => {
    expect.hasAssertions();

    await signUp("joan@example.com", { from: "203.0.113.40" });

    const responses = await Promise.all(
      Array.from(
        { length: 12 },
        async () =>
          await signIn("joan@example.com", {
            from: "203.0.113.41",
            password: "not the password of joan",
          }),
      ),
    );

    const statuses = responses
      .map((response) => response.status)
      .toSorted((left, right) => left - right);

    expect(statuses).toStrictEqual([
      ...Array.from({ length: 5 }, () => 401),
      ...Array.from({ length: 7 }, () => 429),
    ]);
  });

  it("serves the docs under /api", async () => {
    expect.hasAssertions();

    const response = await get("/api/docs");

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
  });

  it.each(["/todos", "/health", "/docs", "/openapi.json"])(
    "serves nothing at %s, outside /api",
    async (path) => {
      expect.hasAssertions();

      await expect(get(path)).resolves.toHaveProperty("status", 404);
    },
  );

  it("serves the authorization server metadata at the origin root, built from PUBLIC_URL", async () => {
    expect.hasAssertions();

    const response = await get("/.well-known/oauth-authorization-server");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      authorization_endpoint: "https://quack.test/oauth/authorize",
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: true,
      code_challenge_methods_supported: ["S256"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      issuer: "https://quack.test",
      response_types_supported: ["code"],
      scopes_supported: ["todos:list", "todos:write", "todos:delete"],
      token_endpoint: "https://quack.test/api/oauth/token",
      token_endpoint_auth_methods_supported: ["none"],
    });
  });

  it("serves the protected resource metadata of /api/mcp, built from PUBLIC_URL", async () => {
    expect.hasAssertions();

    const response = await get("/.well-known/oauth-protected-resource/api/mcp");

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toStrictEqual({
      authorization_servers: ["https://quack.test"],
      bearer_methods_supported: ["header"],
      resource: "https://quack.test/api/mcp",
      scopes_supported: ["todos:list"],
    });
  });

  it.each([
    "/.well-known/oauth-authorization-server",
    "/.well-known/oauth-protected-resource/api/mcp",
  ])("lets any origin read %s, without credentials", async (path) => {
    expect.hasAssertions();

    const origin = { origin: "https://ai-client.example" };

    const url = new URL(path, "http://api.test");

    const [read, preflight] = await Promise.all([
      handler(new Request(url, { headers: origin })),
      handler(
        new Request(url, {
          headers: {
            ...origin,
            "access-control-request-headers": "mcp-protocol-version",
            "access-control-request-method": "GET",
          },
          method: "OPTIONS",
        }),
      ),
    ]);

    for (const response of [read, preflight]) {
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.headers.get("access-control-allow-credentials")).toBeNull();
    }

    expect(preflight.status).toBeLessThan(300);
    expect(preflight.headers.get("access-control-allow-headers")).toBe("mcp-protocol-version");
  });

  const resourceMetadata =
    'resource_metadata="https://quack.test/.well-known/oauth-protected-resource/api/mcp"';

  it.each([
    ["no token", {}],
    ["the public origin and no token", { origin: "https://quack.test" }],
  ])(
    "answers /api/mcp with 401 and the challenge naming its resource metadata, to %s",
    async (_label, headers) => {
      expect.hasAssertions();

      const response = await mcpCall(headers);

      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe(`Bearer ${resourceMetadata}`);
    },
  );

  it("answers /api/mcp to a token no Grant holds with 401 invalid_token (RFC 6750 s3)", async () => {
    expect.hasAssertions();

    const response = await mcpCall({ authorization: "Bearer not-a-token-of-quack" });

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer error="invalid_token", ${resourceMetadata}`,
    );
  });

  it("answers a token request whose body is no form with 415, as OAuth sends only forms", async () => {
    expect.hasAssertions();

    const response = await handler(
      new Request("http://api.test/api/oauth/token", {
        body: JSON.stringify({ grant_type: "authorization_code" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      }),
    );

    expect(response.status).toBe(415);
  });

  it("answers /api/mcp with 403 to a request from another origin, before it looks for a token", async () => {
    expect.hasAssertions();

    const response = await mcpCall({
      authorization: "Bearer not-a-token-of-quack",
      origin: "https://elsewhere.example",
    });

    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate")).toBeNull();
  });

  it("serves nothing else under /.well-known", async () => {
    expect.hasAssertions();

    await expect(get("/.well-known/oauth-protected-resource")).resolves.toHaveProperty(
      "status",
      404,
    );
  });

  it("answers a cross-origin preflight with no CORS header", async () => {
    expect.hasAssertions();

    const response = await handler(
      new Request("http://api.test/api/todos", {
        headers: { "access-control-request-method": "POST", origin: "http://localhost:3000" },
        method: "OPTIONS",
      }),
    );

    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("server routes of the authorization server", () => {
  async function checkAuthorization(clientId: string, cookie?: string) {
    return await handler(
      new Request("http://api.test/api/oauth/authorize/check", {
        body: JSON.stringify({ client_id: clientId }),
        headers:
          cookie === undefined
            ? { "content-type": "application/json" }
            : { "content-type": "application/json", cookie },
        method: "POST",
      }),
    );
  }

  it("answers 401 to a visitor who asks to check an authorization request, and fetches nothing", async () => {
    expect.hasAssertions();

    const clientId = "https://visitor.example.com/client.json";

    const response = await checkAuthorization(clientId);

    expect(response.status).toBe(401);
    expect(fetched).not.toContain(clientId);
  });

  it("fetches the document of the AI Client for a signed-in User", async () => {
    expect.hasAssertions();

    const clientId = "https://signed-in.example.com/client.json";
    const cookie = await sessionCookieOf("check-authorization@example.com", "203.0.113.70");

    const response = await checkAuthorization(clientId, cookie);

    expect(response.status).toBe(400);
    expect(fetched).toContain(clientId);
  });
});

describe("server routes of an AI Client", () => {
  const clientId = claudeClientId;
  const redirectUri = claudeRedirectUri;
  const resource = "https://quack.test/api/mcp";

  const authorizationRequest = {
    client_id: clientId,
    // The pair of RFC 7636 appendix B.
    code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    code_challenge_method: "S256",
    redirect_uri: redirectUri,
    resource,
    response_type: "code",
    scope: "todos:list todos:write",
  };

  async function post(
    path: string,
    body: Readonly<Record<string, string | readonly string[]>>,
    cookie: string,
  ) {
    return await handler(
      new Request(new URL(path, "http://api.test"), {
        body: JSON.stringify(body),
        headers: { "content-type": "application/json", cookie },
        method: "POST",
      }),
    );
  }

  /**
   * The User of `cookie` approves the AI Client on the consent page, with the Permissions it asks for: answers the
   * code it gets back.
   */
  async function approvedCode(cookie: string, scope = authorizationRequest.scope) {
    const request = { ...authorizationRequest, scope };
    const check = await post("/api/oauth/authorize/check", request, cookie);

    const { csrfToken, permissions } = await jsonAs(check, AuthorizationCheck);

    const approved = await post(
      "/api/oauth/authorize/approve",
      { ...request, csrfToken, permissions },
      cookie,
    );

    const { redirectTo } = await jsonAs(approved, Approval);

    return new URL(redirectTo).searchParams.get("code") ?? "";
  }

  async function tokenRequest(params: Readonly<Record<string, string>>, headers = {}) {
    return await handler(
      new Request("http://api.test/api/oauth/token", {
        body: UrlParams.toString(params),
        headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
        method: "POST",
      }),
    );
  }

  async function exchange(code: string, headers: Record<string, string> = {}) {
    return await tokenRequest(
      {
        client_id: clientId,
        code,
        code_verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
        resource,
      },
      headers,
    );
  }

  async function refresh(refreshToken: string) {
    return await tokenRequest({
      client_id: clientId,
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      resource,
    });
  }

  async function statusOfFailedExchange(
    headers: Readonly<Record<string, string>>,
  ): Promise<number> {
    const response = await exchange("not-a-code-of-quack", headers);

    return response.status;
  }

  async function tokensOfApproval(cookie: string, scope?: string): Promise<typeof Tokens.Type> {
    const response = await exchange(await approvedCode(cookie, scope));

    return await jsonAs(response, Tokens);
  }

  /** A header given as `undefined` is left out of the request. */
  async function callTool(
    name: string,
    accessToken: string,
    extra: {
      readonly overrides?: Readonly<Record<string, string | undefined>>;
      readonly toolArguments?: Readonly<Record<string, string>>;
    } = {},
  ) {
    return await handler(
      new Request("http://api.test/api/mcp", {
        body: JSON.stringify({
          id: 1,
          jsonrpc: "2.0",
          method: "tools/call",
          params: {
            _meta: statelessMeta,
            arguments: extra.toolArguments ?? {},
            name,
          },
        }),
        headers: Object.entries<string | undefined>({
          accept: "application/json, text/event-stream",
          authorization: `Bearer ${accessToken}`,
          "content-type": "application/json",
          "mcp-method": "tools/call",
          "mcp-name": name,
          "mcp-protocol-version": "2026-07-28",
          ...extra.overrides,
        }).filter((header): header is [string, string] => header[1] !== undefined),
        method: "POST",
      }),
    );
  }

  it("an AI Client exchanges the code the User approved, then lists their Todos through MCP", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-flow@example.com", "203.0.113.80");
    await post("/api/todos", { title: "Feed the ducks" }, cookie);

    const token = await exchange(await approvedCode(cookie));

    expect({
      cacheControl: token.headers.get("cache-control"),
      pragma: token.headers.get("pragma"),
      status: token.status,
    }).toStrictEqual({ cacheControl: "no-store", pragma: "no-cache", status: 200 });
    const { access_token } = await jsonAs(token, AccessToken);

    const listed = await callTool("todos_list", access_token);

    expect(listed.status).toBe(200);
    await expect(listed.text()).resolves.toContain("Feed the ducks");
  });

  it("the User revokes the Grant of an AI Client: its next call gets 401", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-revoked@example.com", "203.0.113.81");
    const exchanged = await exchange(await approvedCode(cookie));
    const { access_token } = await jsonAs(exchanged, Tokens);
    await expect(callTool("todos_list", access_token)).resolves.toHaveProperty("status", 200);

    const listed = await handler(
      new Request("http://api.test/api/grants", { headers: { cookie } }),
    );

    const [grant] = await jsonAs(listed, Schema.Array(WithId));

    const revoked = await handler(
      new Request(`http://api.test/api/grants/${grant?.id}`, {
        headers: { cookie },
        method: "DELETE",
      }),
    );

    expect(revoked.status).toBe(204);
    await expect(callTool("todos_list", access_token)).resolves.toHaveProperty("status", 401);
  });

  it("the User removes a Permission of an AI Client: its next call needing it steps up, its other tools still work", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-narrowed@example.com", "203.0.113.92");
    const token = await exchange(await approvedCode(cookie, "todos:list todos:write todos:delete"));
    const { access_token } = await jsonAs(token, Tokens);
    await expect(callTool("todos_remove", access_token)).resolves.not.toHaveProperty("status", 403);

    const listed = await handler(
      new Request("http://api.test/api/grants", { headers: { cookie } }),
    );

    const [grant] = await jsonAs(listed, Schema.Array(WithId));

    const narrowed = await handler(
      new Request(`http://api.test/api/grants/${grant?.id}`, {
        body: JSON.stringify({ permissions: ["todos:list", "todos:write"] }),
        headers: { "content-type": "application/json", cookie },
        method: "PATCH",
      }),
    );

    expect(narrowed.status).toBe(200);

    const refused = await callTool("todos_remove", access_token);

    expect(refused.status).toBe(403);
    expect(refused.headers.get("www-authenticate")).toBe(
      'Bearer error="insufficient_scope", scope="todos:list todos:write todos:delete", resource_metadata="https://quack.test/.well-known/oauth-protected-resource/api/mcp"',
    );
    await expect(callTool("todos_list", access_token)).resolves.toHaveProperty("status", 200);
  });

  it("the User adds a Permission to an AI Client: its next call needing it works, with no consent page", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-widened@example.com", "203.0.113.93");
    const token = await exchange(await approvedCode(cookie, "todos:list"));
    const { access_token } = await jsonAs(token, Tokens);

    async function create() {
      return await callTool("todos_create", access_token, {
        toolArguments: { title: "Feed the ducks" },
      });
    }

    await expect(create()).resolves.toHaveProperty("status", 403);

    const listed = await handler(
      new Request("http://api.test/api/grants", { headers: { cookie } }),
    );

    const [grant] = await jsonAs(listed, Schema.Array(WithId));

    const changed = await handler(
      new Request(`http://api.test/api/grants/${grant?.id}`, {
        body: JSON.stringify({ permissions: ["todos:list", "todos:write"] }),
        headers: { "content-type": "application/json", cookie },
        method: "PATCH",
      }),
    );

    expect(changed.status).toBe(200);
    await expect(create()).resolves.toHaveProperty("status", 200);

    const todos = await handler(new Request("http://api.test/api/todos", { headers: { cookie } }));

    await expect(todos.text()).resolves.toContain("Feed the ducks");
  });

  it("an AI Client refreshes its tokens, until it presents a replaced refresh token: then its Grant is revoked", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-refresh@example.com", "203.0.113.83");
    const exchanged = await exchange(await approvedCode(cookie));
    const first = await jsonAs(exchanged, Tokens);
    await expect(callTool("todos_list", first.access_token)).resolves.toHaveProperty("status", 200);

    const refreshed = await refresh(first.refresh_token);

    expect({
      cacheControl: refreshed.headers.get("cache-control"),
      status: refreshed.status,
    }).toStrictEqual({ cacheControl: "no-store", status: 200 });
    const second = await jsonAs(refreshed, Tokens);
    await expect(callTool("todos_list", second.access_token)).resolves.toHaveProperty(
      "status",
      200,
    );

    const reused = await refresh(first.refresh_token);

    expect({ body: await reused.json(), status: reused.status }).toMatchObject({
      body: { error: "invalid_grant" },
      status: 400,
    });

    const afterReuse = await Promise.all([
      callTool("todos_list", second.access_token),
      callTool("todos_list", first.access_token),
      refresh(second.refresh_token),
    ]);

    expect(afterReuse.map(({ status }) => status)).toStrictEqual([401, 401, 400]);
  });

  it("lists the tools a Grant lacks too, so that calling one leads the AI Client to step up", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-list-only@example.com", "203.0.113.82");
    const token = await exchange(await approvedCode(cookie, "todos:list"));
    const { access_token } = await jsonAs(token, AccessToken);

    const listed = await mcpCall({ authorization: `Bearer ${access_token}` });

    expect(listed.status).toBe(200);
    const body = await listed.text();
    expect(body).toContain("todos_list");
    expect(body).toContain("todos_create");
  });

  it("answers a call of a tool whose Permission the Grant lacks with 403 insufficient_scope, naming what to ask for", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-step-up@example.com", "203.0.113.87");
    const token = await exchange(await approvedCode(cookie, "todos:delete todos:list"));
    const { access_token } = await jsonAs(token, AccessToken);

    const response = await callTool("todos_create", access_token);

    expect(response.status).toBe(403);
    expect(response.headers.get("www-authenticate")).toBe(
      'Bearer error="insufficient_scope", scope="todos:list todos:write todos:delete", resource_metadata="https://quack.test/.well-known/oauth-protected-resource/api/mcp"',
    );
  });

  it("decides no step-up for a call with no Mcp-Method header, which the MCP server refuses", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-no-method@example.com", "203.0.113.86");
    const token = await exchange(await approvedCode(cookie, "todos:list"));
    const { access_token } = await jsonAs(token, AccessToken);

    const response = await callTool("todos_create", access_token, {
      overrides: { "mcp-method": undefined },
    });

    expect(response.status).toBe(400);
    expect(response.headers.get("www-authenticate")).toBeNull();
  });

  it("leaves a call of a tool Quack does not have to the MCP server, with no step-up", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-unknown-tool@example.com", "203.0.113.85");
    const token = await exchange(await approvedCode(cookie, "todos:list"));
    const { access_token } = await jsonAs(token, AccessToken);

    const response = await callTool("todos_archive", access_token);

    expect(response.status).not.toBe(403);
    expect(response.headers.get("www-authenticate")).toBeNull();
  });

  it("approving the AI Client again sets the Grant's Permissions to those approved now, and revokes its earlier tokens", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-reapproved@example.com", "203.0.113.84");

    const earlier = await tokensOfApproval(cookie, "todos:list todos:write");
    const { access_token: later } = await tokensOfApproval(cookie, "todos:list");

    await expect(
      mcpCall({ authorization: `Bearer ${earlier.access_token}` }),
    ).resolves.toHaveProperty("status", 401);
    const refused = await refresh(earlier.refresh_token);
    await expect(refused.json()).resolves.toMatchObject({
      error: "invalid_grant",
    });
    await expect(callTool("todos_list", later)).resolves.toHaveProperty("status", 200);
    await expect(callTool("todos_create", later)).resolves.toHaveProperty("status", 403);
  });

  it("answers the token endpoint to any origin, without credentials", async () => {
    expect.hasAssertions();

    const origin = { origin: "https://claude.example.com" };

    const [refused, preflight] = await Promise.all([
      exchange("not-a-code-of-quack", origin),
      handler(
        new Request("http://api.test/api/oauth/token", {
          headers: {
            ...origin,
            "access-control-request-headers": "content-type",
            "access-control-request-method": "POST",
          },
          method: "OPTIONS",
        }),
      ),
    ]);

    expect(refused.status).toBe(400);
    await expect(refused.json()).resolves.toMatchObject({ error: "invalid_grant" });
    expect(preflight.status).toBeLessThan(300);

    for (const response of [refused, preflight]) {
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.headers.get("access-control-allow-credentials")).toBeNull();
    }
  });

  it("answers the 21st failed token request of an address with 429, Retry-After, and an OAuth error, and tells the addresses apart by X-Forwarded-For", async () => {
    expect.hasAssertions();

    const from = { "x-forwarded-for": "203.0.113.90" };

    await expect(
      Promise.all(Array.from({ length: 20 }, async () => await statusOfFailedExchange(from))),
    ).resolves.toStrictEqual(Array.from({ length: 20 }, () => 400));

    const refused = await exchange("not-a-code-of-quack", from);

    const fromAnotherAddress = await exchange("not-a-code-of-quack", {
      "x-forwarded-for": "203.0.113.91",
    });

    const retryAfter = Number(refused.headers.get("retry-after"));

    expect({
      cacheControl: refused.headers.get("cache-control"),
      exposeHeaders: refused.headers.get("access-control-expose-headers"),
      fromAnotherAddress: fromAnotherAddress.status,
      origin: refused.headers.get("access-control-allow-origin"),
      status: refused.status,
    }).toStrictEqual({
      cacheControl: "no-store",
      exposeHeaders: "retry-after",
      fromAnotherAddress: 400,
      origin: "*",
      status: 429,
    });
    expect(retryAfter).toBeGreaterThan(800);
    expect(retryAfter).toBeLessThanOrEqual(900);
    await expect(refused.json()).resolves.toStrictEqual({
      error: "invalid_request",
      error_description: `Too many attempts, retry in ${retryAfter} seconds`,
    });
  });

  it("refuses the access token of a Grant anywhere under /api but /api/mcp", async () => {
    expect.hasAssertions();

    const cookie = await sessionCookieOf("ai-client-bearer@example.com", "203.0.113.81");
    const token = await exchange(await approvedCode(cookie));
    const { access_token } = await jsonAs(token, AccessToken);

    const response = await handler(
      new Request("http://api.test/api/todos", {
        headers: { authorization: `Bearer ${access_token}` },
      }),
    );

    expect(response.status).toBe(401);
  });
});

const admin = Email.make("admin@quack.test");

// An Admin, and Users of more than one Role and Status.
const StoredUsers = Layer.effectDiscard(
  Effect.all([aUser({ email: admin, role: "admin" }), aUser(), aUser({ status: "suspended" })]),
);

function makeSeeded() {
  return HttpRouter.toWebHandler(
    Layer.mergeAll(Routes, StoredUsers).pipe(
      Layer.provide([HttpServer.layerServices, Storage, Config, RecordingHttpClient]),
    ),
  );
}

/** The `usersAt` of an Admin signed in on an app of its own, with Users stored. */
async function asAdmin(): Promise<(search: string) => Promise<Response>> {
  const seeded = makeSeeded();
  onTestFinished(seeded.dispose);

  const credentials = { email: admin, password: Redacted.value(knownPassword) };

  const signInRequest = new Request("http://api.test/api/sign-in", {
    body: JSON.stringify(credentials),
    headers: { "content-type": "application/json" },
    method: "POST",
  });

  const signedIn = await seeded.handler(signInRequest);

  const cookie = cookieOf(signedIn);

  async function usersAt(search: string): Promise<Response> {
    return await seeded.handler(
      new Request(`http://api.test/api/users${search}`, { headers: { cookie } }),
    );
  }

  return usersAt;
}

describe("server routes, with Users stored", () => {
  it("answers /api/users to an Admin, sorted as the query asks, and with 400 when the query is out of bounds", async () => {
    expect.hasAssertions();

    const usersAt = await asAdmin();

    const firstPage = await usersAt("");
    expect({ body: await firstPage.json(), status: firstPage.status }).toMatchObject({
      body: { total: 3 },
      status: 200,
    });

    const outOfBounds = await Promise.all(
      Array.from(
        ["?pageSize=0", "?pageSize=101", "?pageSize=2.5", "?page=0", "?orderBy=id", "?dir=up"],
        usersAt,
      ),
    );

    const outOfBoundsStatuses = outOfBounds.map(({ status }) => status);
    expect(outOfBoundsStatuses).toStrictEqual([400, 400, 400, 400, 400, 400]);
    const byRoleDesc = await usersAt("?orderBy=role&dir=desc&pageSize=1");
    await expect(byRoleDesc.json()).resolves.toMatchObject({ items: [{ role: "user" }] });

    const suspendedPage = await usersAt("?status=suspended&pageSize=100");
    const suspended = await jsonAs(suspendedPage, UsersPage);
    const suspendedStatuses = new Set(suspended.items.map(({ status }) => status));
    expect(suspendedStatuses).toStrictEqual(new Set(["suspended"]));
    await expect(usersAt("?status=deleted")).resolves.toHaveProperty("status", 400);
  });
});
