import { ConfigProvider, Effect, Layer } from "effect";
import { HttpClient, HttpServer } from "effect/http";

import { ApiHandlers } from "#/modules/api/index.ts";
import { MailerMemory } from "#/modules/mail/index.ts";
import { TestDatabase } from "#/modules/testing/lib/test-database.ts";

const NoHttpClient = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make(() => Effect.die("this test fetches nothing: give testApi an httpClient")),
);

/**
 * The whole `Api` on a database of its own, with mails kept in memory (`SentMails`) and `PUBLIC_URL` at
 * `https://quack.test` unless `env` says otherwise. Each call builds a fresh one: provide it to each test.
 */
export function testApi(
  options: {
    readonly env?: Record<string, string>;
    readonly httpClient?: Layer.Layer<HttpClient.HttpClient>;
  } = {},
): Layer.Layer<
  | Layer.Success<typeof ApiHandlers>
  | Layer.Success<typeof MailerMemory>
  | Layer.Success<typeof HttpServer.layerServices>
  | Layer.Success<typeof TestDatabase>,
  Layer.Error<typeof ApiHandlers>
> {
  const config = ConfigProvider.layer(
    ConfigProvider.fromUnknown({ PUBLIC_URL: "https://quack.test", ...options.env }),
  );

  return ApiHandlers.pipe(
    Layer.provideMerge(MailerMemory),
    Layer.provide(options.httpClient ?? NoHttpClient),
    Layer.provideMerge(HttpServer.layerServices),
    Layer.provideMerge(TestDatabase),
    Layer.provideMerge(config),
  );
}
