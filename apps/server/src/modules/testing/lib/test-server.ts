import { PgClient } from "@effect/sql-pg";
import { Effect, Redacted, Schema } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";

/** What the global setup hands the tests: the Postgres server, and the migrated database each test clones. */
export const TestServer = Schema.Struct({ template: Schema.String, url: Schema.String });

export type TestServer = typeof TestServer.Type;

export const testServerKey = "testServer";

export function databaseUrl(serverUrl: string, database: string): string {
  const url = new URL(serverUrl);
  url.pathname = `/${database}`;

  return url.href;
}

/** Runs statements on the server's `postgres` database, as `CREATE DATABASE` cannot run in the one it creates. */
export function onServer<Success, Failure>(
  serverUrl: string,
  statement: (sql: SqlClient.SqlClient) => Effect.Effect<Success, Failure>,
): Effect.Effect<Success, Failure | SqlError> {
  const postgres = PgClient.layer({
    connectTimeout: "2 seconds",
    maxConnections: 1,
    url: Redacted.make(databaseUrl(serverUrl, "postgres")),
  });

  return Effect.gen(function* runOnServer() {
    return yield* statement(yield* SqlClient.SqlClient);
  }).pipe(Effect.provide(postgres));
}
