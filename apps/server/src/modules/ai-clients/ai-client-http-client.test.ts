import { NodeHttpServer } from "@effect/platform-node";
import { assert, it } from "@effect/vitest";
import { ConfigProvider, Effect, Exit, Layer, Option } from "effect";
import { HttpClient, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import type { HttpClientResponse } from "effect/http";
import { vi } from "vite-plus/test";

import { AiClientHttpClient } from "#/modules/ai-clients/index.ts";

vi.setConfig({ testTimeout: 5000 });

/** A server on this machine, as one Quack must not reach unless told to: `/redirect` sends elsewhere. Its port. */
const withLocalServer = Effect.gen(function* withLocalServer() {
  const server = yield* HttpServer.HttpServer;

  yield* HttpServer.serveEffect()(
    Effect.gen(function* answer() {
      const request = yield* HttpServerRequest.HttpServerRequest;

      if (request.url === "/redirect") {
        return HttpServerResponse.empty({ headers: { location: "/document" }, status: 302 });
      }

      return HttpServerResponse.jsonUnsafe({});
    }),
  );

  const { address } = server;

  if (address._tag === "UnixPathAddress") {
    return yield* Effect.die("the local server listens on a socket, not a port");
  }

  return address.port;
});

const get = Effect.fn("get")(function* get(url: string, allowLoopback: boolean) {
  const config = ConfigProvider.fromUnknown({ AI_CLIENT_LOOPBACK_HTTP: String(allowLoopback) });
  const client = AiClientHttpClient.pipe(Layer.provide(ConfigProvider.layer(config)));

  return yield* Effect.exit(HttpClient.get(url).pipe(Effect.provide(client)));
});

function failureOf(exit: Exit.Exit<unknown, unknown>): string {
  return Exit.match(exit, { onFailure: String, onSuccess: () => "" });
}

function statusOf(
  exit: Exit.Exit<HttpClientResponse.HttpClientResponse, unknown>,
): number | "failed" {
  return Exit.match(exit, { onFailure: () => "failed", onSuccess: (response) => response.status });
}

const refusalOf = Effect.fn("refusalOf")(function* refusalOf(url: string, allowLoopback: boolean) {
  const exit = yield* get(url, allowLoopback);

  return Exit.match(exit, { onFailure: String, onSuccess: () => "answered" });
});

it.live("lets public addresses written in the URL through to the connection", () =>
  Effect.gen(function* publicAddresses() {
    // No network in tests: the request may never end. A refused address fails at once, before any connection.
    for (const address of ["160.79.104.10", "8.8.8.8", "[2606:4700::1111]"]) {
      const outcome = yield* get(`https://${address}/document`, false).pipe(
        Effect.timeoutOption("200 millis"),
      );

      assert.notMatch(
        Option.match(outcome, { onNone: () => "", onSome: failureOf }),
        /not a public address/u,
      );
    }
  }),
);

it.live("refuses a host that resolves to this machine", () =>
  Effect.gen(function* refusesLocalhost() {
    const port = yield* withLocalServer;

    assert.match(
      yield* refusalOf(`http://localhost:${port}/document`, false),
      /not a public address/u,
    );
  }).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.live(
  "refuses private, loopback, and special-use addresses written in the URL, without connecting",
  () =>
    Effect.gen(function* refusesPrivateAddresses() {
      const port = yield* withLocalServer;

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
        assert.match(
          yield* refusalOf(`https://${address}/document`, false),
          /not a public address/u,
        );
      }
    }).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.live(
  "reaches this machine when loopback AI Clients are allowed, but still no private address",
  () =>
    Effect.gen(function* reachesLoopback() {
      const port = yield* withLocalServer;
      const exit = yield* get(`http://localhost:${port}/document`, true);

      assert.strictEqual(statusOf(exit), 200);
      assert.match(yield* refusalOf("https://10.0.0.1/document", true), /not a public address/u);
    }).pipe(Effect.provide(NodeHttpServer.layerTest)),
);

it.live("follows no redirect", () =>
  Effect.gen(function* followsNoRedirect() {
    const port = yield* withLocalServer;
    const exit = yield* get(`http://127.0.0.1:${port}/redirect`, true);

    assert.strictEqual(statusOf(exit), 302);
  }).pipe(Effect.provide(NodeHttpServer.layerTest)),
);
