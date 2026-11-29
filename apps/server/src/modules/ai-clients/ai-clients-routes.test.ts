import { Schema } from "effect";
import { UrlParams } from "effect/http";
import { describe, expect, it, vi } from "vite-plus/test";
import type { AiClientId } from "@quack/contracts/grants/grant";
import {
  fetched,
  claudeClientId,
  claudeRedirectUri,
  jsonAs,
  WithId,
  handler,
  sessionCookieOf,
  statelessMeta,
  mcpCall,
} from "#/server-fixtures.ts";

vi.setConfig({ testTimeout: 5000 });

const AccessToken = Schema.Struct({ access_token: Schema.String });

const Tokens = Schema.Struct({ access_token: Schema.String, refresh_token: Schema.String });

const AuthorizationCheck = Schema.Struct({
  csrfToken: Schema.String,
  permissions: Schema.Array(Schema.String),
});

const Approval = Schema.Struct({ redirectTo: Schema.String });

describe("server routes of the authorization server", () => {
  async function checkAuthorization(
    clientId: typeof AiClientId.Encoded,
    cookie?: string,
  ): Promise<Response> {
    return await handler(
      new Request("http://api.test/api/oauth/authorize/check", {
        body: JSON.stringify({ client_id: clientId }),
        headers: { "content-type": "application/json", ...(cookie !== undefined && { cookie }) },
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
  ): Promise<Response> {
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
  async function approvedCode(cookie: string, scope = authorizationRequest.scope): Promise<string> {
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

  async function tokenRequest(
    params: Readonly<Record<string, string>>,
    headers = {},
  ): Promise<Response> {
    return await handler(
      new Request("http://api.test/api/oauth/token", {
        body: UrlParams.toString(params),
        headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
        method: "POST",
      }),
    );
  }

  async function exchange(
    code: string,
    headers: Readonly<Record<string, string>> = {},
  ): Promise<Response> {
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

  async function refresh(refreshToken: string): Promise<Response> {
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
  ): Promise<Response> {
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

    async function create(): Promise<Response> {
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
