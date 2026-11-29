import { NodeServices } from "@effect/platform-node";
import { PgClient, PgMigrator } from "@effect/sql-pg";
import { Effect, Layer, Redacted, Schema, String } from "effect";
import type { Config } from "effect";
import type { SqlClient } from "effect/sql";
import type { MigrationError } from "effect/sql/Migrator";
import { isSqlError } from "effect/sql/SqlError";
import type { SqlError } from "effect/sql/SqlError";

import { DatabaseConfig } from "#/config.ts";
import type { DatabaseSettings } from "#/config.ts";
import { migrationsDirectory } from "#/database/migration-files.ts";

function withoutPassword(url: string): string {
  const parsed = URL.parse(url);

  if (parsed === null || !["postgres:", "postgresql:"].includes(parsed.protocol)) {
    return "a DATABASE_URL that is not a postgres URL";
  }

  if (parsed.password !== "") parsed.password = "***";

  if (parsed.searchParams.has("password")) parsed.searchParams.set("password", "***");

  return parsed.href;
}

const DatabaseUnreachable = Schema.TaggedStruct("DatabaseUnreachable", {
  cause: Schema.Defect(),
  url: Schema.String,
});

function refusesConnection(error: SqlError) {
  return error.reason._tag === "ConnectionError" || error.reason._tag === "AuthenticationError";
}

function unreachable(url: Redacted.Redacted, cause: SqlError) {
  return refusesConnection(cause)
    ? DatabaseUnreachable.make({ cause, url: withoutPassword(Redacted.value(url)) })
    : cause;
}

function connectionTo({ url, maxConnections }: DatabaseSettings) {
  return {
    client: PgClient.layer({
      maxConnections,
      transformQueryNames: String.camelToSnake,
      transformResultNames: String.snakeToCamel,
      url,
    }),
    url,
  };
}

const connection = DatabaseConfig.pipe(Effect.map(connectionTo));

const Migrations = PgMigrator.layer({ loader: PgMigrator.fromFileSystem(migrationsDirectory) });

export type DatabaseUnreachable = typeof DatabaseUnreachable.Type;

export function databaseUnreachableMessage(error: DatabaseUnreachable): string {
  const reason = error.cause instanceof Error ? error.cause.message : "no reason given";

  return `The server cannot connect to Postgres at ${error.url}: ${reason}`;
}

export function databaseAt(
  config: DatabaseSettings,
): Layer.Layer<
  PgClient.PgClient | SqlClient.SqlClient,
  MigrationError | SqlError | DatabaseUnreachable
> {
  const { url, client } = connectionTo(config);

  return Migrations.pipe(
    Layer.provideMerge(client),
    // A failing Layer that provides the client's services, as `catchTag` keeps only what both provide.
    Layer.catchTag("SqlError", (cause) =>
      Layer.effectContext<
        PgClient.PgClient | SqlClient.SqlClient,
        DatabaseUnreachable | SqlError,
        never
      >(Effect.fail(unreachable(url, cause))),
    ),
    Layer.provide(NodeServices.layer),
  );
}

export const Database = Layer.unwrap(DatabaseConfig.pipe(Effect.map(databaseAt)));

export function withDatabase<Success, Failure, Requirements>(
  effect: Effect.Effect<Success, Failure, Requirements>,
): Effect.Effect<
  Success,
  Failure | Config.ConfigError | SqlError | DatabaseUnreachable,
  Exclude<Requirements, PgClient.PgClient | SqlClient.SqlClient>
> {
  return connection.pipe(
    Effect.flatMap(({ url, client }) =>
      effect.pipe(
        Effect.provide(client),
        Effect.mapError((failure) => (isSqlError(failure) ? unreachable(url, failure) : failure)),
      ),
    ),
  );
}

export { withoutPassword };
