import { describe, expect, it, vi } from "vite-plus/test";
import { handler, get, mcpCall } from "#/server-fixtures.ts";

vi.setConfig({ testTimeout: 5000 });

describe("server routes, docs and discovery", () => {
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
  ] as const)(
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
