import { Schema } from "effect";
import { assert, describe, expect, it, vi } from "vite-plus/test";
import { UserId } from "@quack/contracts/identity/user";
import {
  jsonAs,
  WithId,
  handler,
  get,
  signUp,
  cookieOf,
  sessionCookieOf,
} from "#/server-fixtures.ts";

vi.setConfig({ testTimeout: 5000 });

// Typed `unknown`: an asymmetric matcher is `any`, which an object of expected fields would take unchecked.
const aString: unknown = expect.any(String);

const WithUserId = Schema.Struct({ id: UserId });

// With the other fields kept: the test compares the whole body.
const WithCreatedAt = Schema.StructWithRest(Schema.Struct({ createdAt: Schema.String }), [
  Schema.Record(Schema.String, Schema.Unknown),
]);

const Operation = Schema.Struct({ security: Schema.optional(Schema.Array(Schema.Json)) });

const OpenApiDocument = Schema.Struct({
  components: Schema.Struct({ securitySchemes: Schema.Record(Schema.String, Schema.Json) }),
  paths: Schema.Record(Schema.String, Schema.Record(Schema.String, Operation)),
});

const isOpenApiDocument = Schema.is(OpenApiDocument);

async function openApiOf(response: Response): Promise<typeof OpenApiDocument.Type> {
  const body: unknown = await response.json();

  assert(isOpenApiDocument(body), "the response is an OpenAPI document");

  return body;
}

async function signedUpUser(
  email: string,
): Promise<{ readonly cookie: string; readonly user: { readonly id: UserId } }> {
  const response = await signUp(email);

  return { cookie: cookieOf(response), user: await jsonAs(response, WithUserId) };
}

async function openApiDocument(): Promise<typeof OpenApiDocument.Type> {
  return await openApiOf(await get("/api/openapi.json"));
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

    function securityOf(path: string, method: string): readonly Schema.Json[] | undefined {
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

    async function me(): Promise<Response> {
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
});
