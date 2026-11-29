import { Schema } from "effect";

import { parseMigrationFileName } from "#/database/migration-files.ts";
import type { MigrationId } from "#/database/migration-files.ts";
import type { AppliedMigration } from "#/database/rollback.ts";

const MAX_IDENTIFIER_LENGTH = 63;

interface RecordedCheck {
  readonly behind: readonly AppliedMigration[];
  readonly diverged: readonly {
    readonly file: string;
    readonly id: MigrationId;
    readonly recorded: string;
  }[];
}

export const sharedDatabase = "quack";

export function ownDatabaseName(branch: string): string {
  return `${sharedDatabase}_${branch
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, "_")
    .replaceAll(/^_+/gu, "")}`
    .slice(0, MAX_IDENTIFIER_LENGTH)
    .replace(/_+$/u, "");
}

export function databaseFor({
  devDatabase,
  branch,
  migrations,
  defaultMigrations,
}: {
  readonly devDatabase: string | undefined;
  readonly branch: string;
  readonly migrations: readonly string[];
  readonly defaultMigrations: readonly string[];
}): string {
  const addsMigrations = migrations.some((migration) => !defaultMigrations.includes(migration));

  return devDatabase === "own" || addsMigrations ? ownDatabaseName(branch) : sharedDatabase;
}

export const Divergence = Schema.Struct({
  file: Schema.String,
  id: Schema.Int,
  recorded: Schema.String,
});

export function checkRecorded({
  migrations,
  recorded,
}: {
  readonly migrations: readonly string[];
  readonly recorded: readonly AppliedMigration[];
}): RecordedCheck {
  const files = migrations.flatMap((file) => {
    const parsed = parseMigrationFileName(file);

    return parsed === undefined ? [] : [{ ...parsed, file }];
  });

  return {
    behind: recorded.filter(({ id }) => !files.some((file) => file.id === id)),
    diverged: recorded.flatMap(({ id, name }) =>
      files.flatMap((file) =>
        file.id === id && file.name !== name ? [{ file: file.file, id, recorded: name }] : [],
      ),
    ),
  };
}

export type { RecordedCheck };
