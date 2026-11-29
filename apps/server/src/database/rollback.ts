import { Cause, Effect, Result, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";

import { MigrationId, loadMigrationFiles } from "#/database/migration-files.ts";
import type { MigrationFile } from "#/database/migration-files.ts";

function label({ id, name }: AppliedMigration): string {
  return `${id}_${name}`;
}

function fileName({ id, name }: AppliedMigration): string {
  return `${String(id).padStart(4, "0")}_${name}.ts`;
}

function step(
  migration: AppliedMigration,
  files: readonly MigrationFile[],
): Result.Result<RollbackStep, string> {
  const file = files.find(({ name }) => name === fileName(migration));

  if (file === undefined) {
    return Result.fail(
      `Migration ${label(migration)} is applied, but no file ${fileName(migration)} holds it: check out the code that added it.`,
    );
  }

  const { down } = file.exports;

  if (!Effect.isEffect(down)) {
    return Result.fail(`${file.name} exports no down Effect: it cannot be reverted.`);
  }

  // A migration's down needs the SqlClient only, as its up does for the Migrator.
  return Result.succeed({ ...migration, down });
}

function reason(cause: Cause.Cause<unknown>): string {
  const error = Cause.squash(cause);

  if (error instanceof Error) return error.message;

  return String(error);
}

// With no target, the latest migration alone.
function revertedOf(
  latestFirst: readonly AppliedMigration[],
  to: number | undefined,
): readonly AppliedMigration[] {
  if (to === undefined) return latestFirst.slice(0, 1);

  return latestFirst.filter(({ id }) => id > to);
}

const AppliedRow = Schema.Struct({ migrationId: MigrationId, name: Schema.String });

export const MIGRATIONS_TABLE = "effect_sql_migrations";

export const RollbackFailed = Schema.TaggedStruct("RollbackFailed", { message: Schema.String });

export interface AppliedMigration {
  readonly id: MigrationId;
  readonly name: string;
}

export interface RollbackStep extends AppliedMigration {
  readonly down: Effect.Effect<unknown, unknown, SqlClient.SqlClient>;
}

export function rollbackPlan({
  applied,
  files,
  to,
}: {
  readonly applied: readonly AppliedMigration[];
  readonly files: readonly MigrationFile[];
  readonly to: number | undefined;
}): Result.Result<readonly RollbackStep[], string> {
  const latestFirst = [...applied].sort((first, second) => second.id - first.id);

  return Result.all(revertedOf(latestFirst, to).map((migration) => step(migration, files)));
}

export const migrationsTableExists = Effect.gen(function* migrationsTableExists() {
  const sql = yield* SqlClient.SqlClient;

  const found = yield* SqlSchema.findAll({
    Request: Schema.Void,
    Result: Schema.Struct({ found: Schema.Int }),
    execute: () => sql`SELECT 1 AS found WHERE to_regclass(${MIGRATIONS_TABLE}) IS NOT NULL`,
  })();

  return found.length > 0;
});

export const appliedMigrations = Effect.gen(function* appliedMigrations() {
  const sql = yield* SqlClient.SqlClient;

  const rows = yield* SqlSchema.findAll({
    Request: Schema.Void,
    Result: AppliedRow,
    execute: () => sql`SELECT migration_id, name FROM ${sql(MIGRATIONS_TABLE)}`,
  })();

  return rows.map(({ migrationId, name }): AppliedMigration => ({ id: migrationId, name }));
});

export const rollback = Effect.fn("rollback")(function* rollback({
  directory,
  to,
}: {
  readonly directory: string;
  readonly to: number | undefined;
}) {
  const sql = yield* SqlClient.SqlClient;
  const files = yield* loadMigrationFiles(directory);

  return yield* sql.withTransaction(
    Effect.gen(function* runRollback() {
      if (!(yield* migrationsTableExists)) return [];
      // The lock the Migrator takes: a server starting meanwhile waits for the rollback to end.
      yield* sql`LOCK TABLE ${sql(MIGRATIONS_TABLE)} IN ACCESS EXCLUSIVE MODE`;
      const applied = yield* appliedMigrations;

      const steps = yield* Result.match(rollbackPlan({ applied, files, to }), {
        onFailure: (message) => Effect.fail(RollbackFailed.make({ message })),
        onSuccess: Effect.succeed,
      });

      for (const migration of steps) {
        yield* migration.down.pipe(
          Effect.catchCause((cause) =>
            Effect.fail(
              RollbackFailed.make({
                message: `Migration ${label(migration)} could not be reverted: ${reason(cause)}`,
              }),
            ),
          ),
        );
        yield* sql`DELETE FROM ${sql(MIGRATIONS_TABLE)} WHERE migration_id = ${migration.id}`;
        yield* Effect.log(`Reverted migration ${label(migration)}`);
      }

      return steps.map((migration) => label(migration));
    }),
  );
});
