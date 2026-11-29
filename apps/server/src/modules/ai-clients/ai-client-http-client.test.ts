import * as Http from "node:http";
import type { AddressInfo } from "node:net";

import { ConfigProvider, Effect, Exit, Layer } from "effect";
import { HttpClient } from "effect/http";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";

import { AiClientHttpClient } from "#/modules/ai-clients/index.ts";

/** A server on this machine, as one Quack must not reach unless told to: `/redirect` sends elsewhere. */
const local = Http.createServer((request, response) => {
  if (request.url === "/redirect") {
    response.writeHead(302, { location: "/document" }).end();
  } else {
    response.writeHead(200, { "content-type": "application/json" }).end("{}");
  }
});

let port = 0;

beforeAll(async () => {
  const { promise, resolve } = Promise.withResolvers<null>();
  local.listen(0, "127.0.0.1", () => {
    resolve(null);
  });
  await promise;
  ({ port } = local.address() as AddressInfo);
});

afterAll(async () => {
  const { promise, resolve } = Promise.withResolvers<null>();
  local.close(() => {
    resolve(null);
  });
  await promise;
});

const get = (url: string, allowLoopback: boolean) =>
  HttpClient.get(url).pipe(
    Effect.provide(
      AiClientHttpClient.pipe(
        Layer.provide(
          ConfigProvider.layer(
            ConfigProvider.fromUnknown({ AI_CLIENT_LOOPBACK_HTTP: String(allowLoopback) }),
          ),
        ),
      ),
    ),
    Effect.runPromiseExit,
  );

const refusalOf = async (url: string, allowLoopback = false) => {
  const exit = await get(url, allowLoopback);

  return Exit.isFailure(exit) ? String(exit.cause) : "answered";
};

it("lets public addresses written in the URL through to the connection", async () => {
  // No network in tests: the request may never end. A refused address fails at once, before any connection.
  for (const address of ["160.79.104.10", "8.8.8.8", "[2606:4700::1111]"]) {
    const exit = await HttpClient.get(`https://${address}/document`).pipe(
      Effect.timeoutOption("200 millis"),
      Effect.provide(
        AiClientHttpClient.pipe(
          Layer.provide(ConfigProvider.layer(ConfigProvider.fromUnknown({}))),
        ),
      ),
      Effect.runPromiseExit,
    );

    expect(Exit.isFailure(exit) ? String(exit.cause) : "").not.toMatch(/not a public address/u);
  }
});

it("refuses a host that resolves to this machine", async () => {
  await expect(refusalOf(`http://localhost:${port}/document`)).resolves.toMatch(
    /not a public address/u,
  );
});

it("refuses private, loopback, and special-use addresses written in the URL, without connecting", async () => {
  const addresses = [
    `127.0.0.1:${port}`,
    "10.0.0.1",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "[::1]",
    "[::ffff:127.0.0.1]",
    "[::ffff:10.0.0.1]",
    "[fd00::1]",
    "[fe80::1]",
  ];

  for (const address of addresses) {
    await expect(refusalOf(`https://${address}/document`)).resolves.toMatch(
      /not a public address/u,
    );
  }
});

it("reaches this machine when loopback AI Clients are allowed, but still no private address", async () => {
  const exit = await get(`http://localhost:${port}/document`, true);

  expect(Exit.isSuccess(exit) && exit.value.status).toBe(200);
  await expect(refusalOf("https://10.0.0.1/document", true)).resolves.toMatch(
    /not a public address/u,
  );
});

it("follows no redirect", async () => {
  const exit = await get(`http://127.0.0.1:${port}/redirect`, true);

  expect(Exit.isSuccess(exit) && exit.value.status).toBe(302);
});
