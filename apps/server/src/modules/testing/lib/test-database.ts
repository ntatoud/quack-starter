import { PgClient } from "@effect/sql-pg";
import { Clock, Effect, Layer, Redacted, Schema, String } from "effect";
import { SecureRandom } from "effect/crypto";
import { inject } from "vite-plus/test";

import {
  databaseUrl,
  onServer,
  TestServer,
  testServerKey,
} from "#/modules/testing/lib/test-server.ts";

// A test that moves its TestClock would otherwise expire the pool's connections, and wait for new ones.
const realClock = Layer.succeed(Clock.Clock, Clock.Clock.defaultValue());

/**
 * The URL of a database of its own, cloned from the template the global setup migrated, and dropped when the scope
 * closes: for a test of what connects by URL, such as the seed.
 */
export const testDatabaseUrl = Effect.gen(function* testDatabaseUrl() {
  // `ProvidedContext` cannot be augmented from here, so `inject` takes no key: vitest is a dependency of
  // vite-plus, not of the server. What it returns is decoded below.
  const provided: unknown = Reflect.apply(inject, undefined, [testServerKey]);
  const { url, template } = yield* Schema.decodeUnknownEffect(TestServer)(provided);

  const name = `${template}_${SecureRandom.uuidV4Unsafe().replaceAll("-", "")}`;

  yield* Effect.acquireRelease(
    onServer(url, (sql) => sql`CREATE DATABASE ${sql(name)} TEMPLATE ${sql(template)}`),
    () =>
      onServer(url, (sql) => sql`DROP DATABASE IF EXISTS ${sql(name)} WITH (FORCE)`).pipe(
        Effect.orDie,
      ),
  );

  return databaseUrl(url, name);
}).pipe(Effect.orDie);

/**
 * A database of its own, cloned from the template the global setup migrated, and dropped when the Layer is released.
 * Each build is a fresh database: provide it to each test.
 */
export const TestDatabase = Layer.unwrap(
  testDatabaseUrl.pipe(
    Effect.map((url) =>
      PgClient.layer({
        maxConnections: 4,
        transformQueryNames: String.camelToSnake,
        transformResultNames: String.snakeToCamel,
        url: Redacted.make(url),
      }).pipe(Layer.provide(realClock)),
    ),
  ),
).pipe(Layer.orDie);
