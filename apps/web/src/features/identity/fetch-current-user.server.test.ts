import { createServer } from "node:http";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";

import { User } from "@quack/contracts/identity/user";
import { Schema } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";

import { fetchCurrentUser } from "#/features/identity/lib/fetch-current-user.server.ts";

vi.setConfig({ testTimeout: 5000 });

type Reply = (response: ServerResponse) => void;

function json(
  status: number,
  body: Readonly<Record<string, string | null>>,
  headers: Readonly<Record<string, string>> = {},
): Reply {
  return (response: ServerResponse) => {
    response.writeHead(status, { "content-type": "application/json", ...headers });
    response.end(JSON.stringify(body));
  };
}

const ada = {
  createdAt: "2026-01-01T00:00:00.000Z",
  email: "ada@example.com",
  id: "1",
  lastSignInAt: null,
  onboardedAt: "2026-01-01T00:00:00.000Z",
  profile: null,
  role: "user",
  status: "active",
  timeZone: "Europe/Paris",
};

// What the API's me answers: the User, with what only they see of it.
const adaAsMe = { ...ada, pendingEmail: null };

const received: { readonly url: string | undefined; readonly headers: IncomingHttpHeaders }[] = [];
const answerWithAda = json(200, adaAsMe);
const reply = { current: answerWithAda };

const upstream = createServer((request, response) => {
  received.push({ headers: request.headers, url: request.url });
  reply.current(response);
});

const { promise: listening, resolve: listened } = Promise.withResolvers<URL>();
const isAddress = Schema.is(Schema.Struct({ port: Schema.Finite }));

async function startUpstream(): Promise<void> {
  received.length = 0;
  reply.current = answerWithAda;

  if (!upstream.listening) {
    // Never closed: the worker's end takes it down, and `unref` keeps it from holding the worker up.
    upstream.unref();
    upstream.listen(0, "127.0.0.1", () => {
      const address = upstream.address();

      if (isAddress(address)) listened(new URL(`http://127.0.0.1:${address.port}`));
    });
  }

  await listening;
}

describe("fetchCurrentUser()", () => {
  it("asks the API's me with the cookie of the request, and answers with the User", async () => {
    expect.hasAssertions();

    await startUpstream();

    const { user, setCookie } = await fetchCurrentUser({
      apiUrl: await listening,
      clientIp: "203.0.113.7",
      cookie: "session=abc; theme=dark",
    });

    expect({ setCookie, user: Schema.encodeSync(Schema.NullOr(User))(user) }).toStrictEqual({
      setCookie: [],
      user: ada,
    });
    expect(received).toHaveLength(1);
    expect(received[0]?.url).toBe("/api/me");
    expect(received[0]?.headers.cookie).toBe("session=abc; theme=dark");
    expect(received[0]?.headers["x-forwarded-for"]).toBe("203.0.113.7");
  });

  it("sends no cookie and names no client when the request has none", async () => {
    expect.hasAssertions();

    await startUpstream();

    reply.current = json(401, { _tag: "Unauthenticated" });

    await fetchCurrentUser({ apiUrl: await listening, clientIp: undefined, cookie: undefined });

    expect(received[0]?.headers.cookie).toBeUndefined();
    expect(received[0]?.headers["x-forwarded-for"]).toBeUndefined();
  });

  it("answers null when the API says Unauthenticated", async () => {
    expect.hasAssertions();

    await startUpstream();

    reply.current = json(401, { _tag: "Unauthenticated" });

    const { user } = await fetchCurrentUser({
      apiUrl: await listening,
      clientIp: undefined,
      cookie: "session=unknown",
    });

    expect(user).toBeNull();
  });

  it("hands over the session cookie the API extends, with its attributes", async () => {
    expect.hasAssertions();

    await startUpstream();

    reply.current = json(200, adaAsMe, {
      "set-cookie": "session=abc; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax",
    });

    const { setCookie } = await fetchCurrentUser({
      apiUrl: await listening,
      clientIp: undefined,
      cookie: "session=abc",
    });

    expect(setCookie).toStrictEqual([
      "session=abc; Max-Age=2592000; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
  });

  it("hands over the session cookie the API clears with Unauthenticated", async () => {
    expect.hasAssertions();

    await startUpstream();

    reply.current = json(
      401,
      { _tag: "Unauthenticated" },
      { "set-cookie": "session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax" },
    );

    const { user, setCookie } = await fetchCurrentUser({
      apiUrl: await listening,
      clientIp: undefined,
      cookie: "session=expired",
    });

    expect(user).toBeNull();
    expect(setCookie).toStrictEqual([
      "session=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax",
    ]);
  });

  it("rejects when the API fails, so a failure is not taken for a visitor without a Session", async () => {
    expect.hasAssertions();

    await startUpstream();

    reply.current = json(500, {});

    await expect(
      fetchCurrentUser({ apiUrl: await listening, clientIp: undefined, cookie: "session=abc" }),
    ).rejects.toThrow("undeclared status code (500");
  });
});
