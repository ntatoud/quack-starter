import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";

import { describe, expect, it, vi } from "vite-plus/test";

import { ApiRelayHandler } from "#/lib/api-relay.ts";
import type { ApiRelayHandleResult } from "#/lib/api-relay.ts";

vi.setConfig({ testTimeout: 5000 });

function ok(response: ServerResponse): void {
  response.end("ok");
}

interface Received extends Pick<IncomingMessage, "headers" | "method" | "url"> {
  readonly body: string;
}

const received: Received[] = [];
const reply = { current: ok };

const upstream = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on("data", (chunk: Buffer) => {
    chunks.push(chunk);
  });
  request.on("end", () => {
    received.push({
      body: Buffer.concat(chunks).toString(),
      headers: request.headers,
      method: request.method,
      url: request.url,
    });
    reply.current(response);
  });
});

const { promise: listening, resolve: listened } = Promise.withResolvers<URL>();

async function startUpstream(answer: typeof ok = ok): Promise<void> {
  received.length = 0;
  reply.current = answer;

  if (!upstream.listening) {
    // Never closed: the worker's end takes it down, and `unref` keeps it from holding the worker up.
    upstream.unref();
    upstream.listen(0, "127.0.0.1", () => {
      const address = upstream.address();

      if (address instanceof Object) listened(new URL(`http://127.0.0.1:${address.port}`));
    });
  }

  await listening;
}

async function handle(
  url: Readonly<URL>,
  path: string,
  request: { init?: RequestInit | undefined; clientIp?: string | undefined } = {},
): Promise<ApiRelayHandleResult> {
  return await new ApiRelayHandler({ url }).handle(
    new Request(new URL(path, "http://web.test"), request.init),
    { context: { clientIp: request.clientIp }, prefix: "/api" },
  );
}

async function relay(
  path: string,
  init?: RequestInit,
  clientIp: string | undefined = "203.0.113.7",
): Promise<Response> {
  const { response } = await handle(await listening, path, { clientIp, init });

  if (response === undefined) throw new Error(`${path} was not relayed`);

  return response;
}

describe("the ApiRelayHandler", () => {
  it("sends the path and the query to the upstream as they came", async () => {
    expect.hasAssertions();

    await startUpstream();
    await relay("/api/todos/42?filter=open&sort=a%20b");

    expect(received).toHaveLength(1);
    expect(received[0]?.method).toBe("GET");
    expect(received[0]?.url).toBe("/api/todos/42?filter=open&sort=a%20b");
  });

  it("sends the method, the body, its content type, and the Cookie header", async () => {
    expect.hasAssertions();

    await startUpstream();
    await relay("/api/todos", {
      body: JSON.stringify({ title: "Ship it" }),
      headers: { "content-type": "application/json", cookie: "session=abc; theme=dark" },
      method: "POST",
    });

    expect(received[0]?.method).toBe("POST");
    expect(received[0]?.headers["content-type"]).toBe("application/json");
    expect(received[0]?.headers.cookie).toBe("session=abc; theme=dark");
    expect(received[0]?.body).toBe('{"title":"Ship it"}');
  });

  it("sends a body whose client asked for 100 Continue first", async () => {
    expect.hasAssertions();

    await startUpstream();

    // `curl` sends `Expect: 100-continue` with a large body, and `fetch` refuses to send that header.
    const response = await relay("/api/todos", {
      body: '{"title":"Ship it"}',
      headers: { "content-type": "application/json", expect: "100-continue" },
      method: "POST",
    });

    expect(response.status).toBe(200);
    expect(received[0]?.body).toBe('{"title":"Ship it"}');
    expect(received[0]?.headers.expect).toBeUndefined();
  });

  it("returns every Set-Cookie header of the upstream, each as its own header", async () => {
    expect.hasAssertions();

    await startUpstream((response) => {
      response.setHeader("set-cookie", [
        "session=abc; Path=/; HttpOnly; SameSite=Lax",
        "theme=dark; Path=/",
      ]);
      response.end();
    });

    const response = await relay("/api/sign-in", { method: "POST" });

    expect(response.headers.getSetCookie()).toStrictEqual([
      "session=abc; Path=/; HttpOnly; SameSite=Lax",
      "theme=dark; Path=/",
    ]);
  });

  it("replaces the client's X-Forwarded-For with the address it sees", async () => {
    expect.hasAssertions();

    await startUpstream();
    await relay("/api/todos", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" } });

    expect(received[0]?.headers["x-forwarded-for"]).toBe("203.0.113.7");
  });

  it("sets X-Forwarded-For when the client sent none", async () => {
    expect.hasAssertions();

    await startUpstream();
    await relay("/api/todos");

    expect(received[0]?.headers["x-forwarded-for"]).toBe("203.0.113.7");
  });

  it("drops the client's X-Forwarded-For when it sees no address", async () => {
    expect.hasAssertions();

    await startUpstream();
    await handle(await listening, "/api/todos", {
      init: { headers: { "x-forwarded-for": "1.2.3.4" } },
    });

    expect(received[0]?.headers["x-forwarded-for"]).toBeUndefined();
  });

  it("returns the status, the headers, and the body of the upstream, not those of its connection", async () => {
    expect.hasAssertions();

    await startUpstream((response) => {
      response.writeHead(404, { "content-type": "application/json" });
      response.end('{"_tag":"TodoNotFound"}');
    });

    const response = await relay("/api/todos/missing/complete", { method: "POST" });

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("connection")).toBeNull();
    expect(response.headers.get("keep-alive")).toBeNull();
    await expect(response.json()).resolves.toStrictEqual({ _tag: "TodoNotFound" });
  });

  it("returns a response with no body as it is", async () => {
    expect.hasAssertions();

    await startUpstream((response) => {
      response.writeHead(204);
      response.end();
    });

    const response = await relay("/api/todos/42", { method: "DELETE" });

    expect(response.status).toBe(204);
    await expect(response.text()).resolves.toBe("");
  });

  it("returns the length of a body it did not decode", async () => {
    expect.hasAssertions();

    await startUpstream((response) => {
      response.writeHead(200, { "content-length": 19, "content-type": "application/json" });
      response.end();
    });

    const response = await relay("/api/todos", { method: "HEAD" });

    expect(response.headers.get("content-length")).toBe("19");
  });

  it("returns a redirect to the client and does not follow it", async () => {
    expect.hasAssertions();

    await startUpstream((response) => {
      response.writeHead(302, { location: "/api/elsewhere" });
      response.end();
    });

    const response = await relay("/api/todos");

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/api/elsewhere");
    expect(received).toHaveLength(1);
  });

  it("returns a compressed body decoded, without the headers of its encoding", async () => {
    expect.hasAssertions();

    const body = gzipSync('{"compressed":true}');
    await startUpstream((response) => {
      response.writeHead(200, {
        "content-encoding": "gzip",
        "content-length": body.length,
        "content-type": "application/json",
      });
      response.end(body);
    });

    const response = await relay("/api/todos", { headers: { "accept-encoding": "gzip" } });

    expect(response.headers.get("content-encoding")).toBeNull();
    expect(response.headers.get("content-length")).toBeNull();
    await expect(response.json()).resolves.toStrictEqual({ compressed: true });
  });

  it("answers 502 when the upstream cannot be reached", async () => {
    expect.hasAssertions();

    await startUpstream();

    // Port 1 is reserved: nothing listens there.
    const { response } = await handle(new URL("http://127.0.0.1:1"), "/api/todos", {
      clientIp: "203.0.113.7",
    });

    expect(response?.status).toBe(502);
  });

  it("relays the paths under the prefix it is given", async () => {
    expect.hasAssertions();

    await startUpstream();

    const { response } = await new ApiRelayHandler({ url: await listening }).handle(
      new Request("http://web.test/.well-known/oauth-authorization-server"),
      { context: { clientIp: "203.0.113.7" }, prefix: "/.well-known" },
    );

    expect(response?.status).toBe(200);
    expect(received[0]?.url).toBe("/.well-known/oauth-authorization-server");
  });

  it.each(["/", "/todos", "/apionly"])("does not relay %s, outside its prefix", async (path) => {
    expect.hasAssertions();

    await startUpstream();
    const result = await handle(await listening, path, { clientIp: "203.0.113.7" });

    expect(result).toStrictEqual({ matched: false, response: undefined });
    expect(received).toHaveLength(0);
  });
});
