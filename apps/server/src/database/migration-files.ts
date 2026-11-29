import { Array, Effect, FileSystem, Order, Path, Schema } from "effect";
import type { SqlClient } from "effect/sql";

const NAME = /^(?<id>\d{4})_(?<name>[a-z0-9]+(?:_[a-z0-9]+)*)\.ts$/u;

/** A migration file, with the id its name starts with. */
interface NumberedFile {
  readonly file: MigrationFile;
  readonly id: MigrationId;
}

function exportProblems({ name, exports }: MigrationFile): readonly string[] {
  const problems: string[] = [];

  if (!Effect.isEffect(exports.default)) {
    problems.push(`${name} exports no default Effect: it is the migration's up.`);
  }

  if (!Effect.isEffect(exports.down)) {
    problems.push(`${name} exports no down Effect: every migration can be reverted.`);
  }

  return problems;
}

// A migration needs the SqlClient only, as the Migrator provides it.
function isMigration(value: unknown): value is Required<MigrationExports>["down"] {
  return Effect.isEffect(value);
}

function exportOf(
  loaded: unknown,
  key: keyof MigrationExports,
): MigrationExports[keyof MigrationExports] {
  if (typeof loaded !== "object" || loaded === null) return undefined;

  const value: unknown = Reflect.get(loaded, key);

  if (!isMigration(value)) return undefined;

  return value;
}

/** The ids from 1 to `highest`, none when it is 0: `Array.range` gives at least one. */
function idsUpTo(highest: number): readonly number[] {
  if (highest === 0) return [];

  return Array.range(1, highest);
}

// A dynamic `import()` is typed `any`: read only the two exports a migration may declare.
function exportsOf(loaded: unknown): MigrationExports {
  const up = exportOf(loaded, "default");
  const down = exportOf(loaded, "down");

  return { ...(up && { default: up }), ...(down && { down }) };
}

/** The number a migration file starts with, which the migrations table records. */
export const MigrationId = Schema.Int.pipe(Schema.brand("MigrationId"));

export type MigrationId = typeof MigrationId.Type;

export const migrationsDirectory = `${import.meta.dirname}/migrations`;

export function parseMigrationFileName(
  file: string,
): { readonly id: MigrationId; readonly name: string } | undefined {
  const { id, name } = NAME.exec(file)?.groups ?? {};

  if (id === undefined || name === undefined) return undefined;

  return { id: MigrationId.make(Number(id)), name };
}

export const migrationFileNames = Effect.fn("migrationFileNames")(function* namesIn(
  directory: string,
) {
  const fs = yield* FileSystem.FileSystem;
  const names = yield* fs.readDirectory(directory);

  return names.filter((name) => !name.startsWith("."));
});

export interface MigrationFile {
  readonly name: string;
  readonly exports: MigrationExports;
}

/** What a migration file declares it exports; `migrationProblems` reports what is not an Effect. */
export interface MigrationExports {
  readonly default?: Effect.Effect<unknown, unknown, SqlClient.SqlClient>;
  readonly down?: Effect.Effect<unknown, unknown, SqlClient.SqlClient>;
}

export const loadMigrationFiles = Effect.fn("loadMigrationFiles")(function* loadIn(
  directory: string,
) {
  const path = yield* Path.Path;
  const names = yield* migrationFileNames(directory);

  return yield* Effect.forEach(
    names,
    (name) => {
      if (!NAME.test(name)) return Effect.succeed<MigrationFile>({ exports: {}, name });

      return Effect.promise(async (): Promise<MigrationFile> => {
        const loaded: unknown = await import(path.join(directory, name));

        return { exports: exportsOf(loaded), name };
      });
    },
    { concurrency: "unbounded" },
  );
});

export function migrationProblems(files: readonly MigrationFile[]): readonly string[] {
  const named: readonly NumberedFile[] = files.flatMap((file) => {
    const id = NAME.exec(file.name)?.[1];

    if (id === undefined) return [];

    return [{ file, id: MigrationId.make(Number(id)) }];
  });

  const byId = Array.groupBy(named, ({ id }) => String(id));
  const highest = Math.max(0, ...named.map(({ id }) => id));

  return [
    ...files.flatMap((file) => {
      if (NAME.test(file.name)) return [];

      return [`${file.name} is not named <4-digit id>_<snake_case_name>.ts.`];
    }),
    ...idsUpTo(highest).flatMap((id) => {
      const owners = Array.sort(
        (byId[String(id)] ?? []).map(({ file }) => file.name),
        Order.String,
      );

      if (owners.length === 0) {
        return [`Migration ${id} is missing: the ids must run from 1 with no gap.`];
      }

      if (owners.length > 1) {
        return [
          `Migration ${id} is used by ${owners.join(" and ")}: each id belongs to one migration.`,
        ];
      }

      return [];
    }),
    ...files.flatMap((file) => {
      if (!NAME.test(file.name)) return [];

      return exportProblems(file);
    }),
  ];
}
