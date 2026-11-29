import { Array, Effect, FileSystem, Order, Path } from "effect";

export const migrationsDirectory = `${import.meta.dirname}/migrations`;

const NAME = /^(?<id>\d{4})_(?<name>[a-z0-9]+(?:_[a-z0-9]+)*)\.ts$/u;

export const parseMigrationFileName = (
  file: string,
): { readonly id: number; readonly name: string } | undefined => {
  const { id, name } = NAME.exec(file)?.groups ?? {};

  return id === undefined || name === undefined ? undefined : { id: Number(id), name };
};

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

/** What a migration file declares it exports; `migrationProblems` checks that they are Effects. */
export interface MigrationExports {
  readonly default?: Effect.Effect<unknown, unknown, unknown>;
  readonly down?: Effect.Effect<unknown, unknown, unknown>;
}

export const loadMigrationFiles = Effect.fn("loadMigrationFiles")(function* loadIn(
  directory: string,
) {
  const path = yield* Path.Path;
  const names = yield* migrationFileNames(directory);

  return yield* Effect.forEach(
    names,
    (name) =>
      NAME.test(name)
        ? Effect.promise(async (): Promise<MigrationFile> => ({
            exports: (await import(path.join(directory, name))) as MigrationExports,
            name,
          }))
        : Effect.succeed<MigrationFile>({ exports: {}, name }),
    { concurrency: "unbounded" },
  );
});

const exportProblems = ({ name, exports }: MigrationFile): readonly string[] => [
  ...(Effect.isEffect(exports.default)
    ? []
    : [`${name} exports no default Effect: it is the migration's up.`]),
  ...(Effect.isEffect(exports.down)
    ? []
    : [`${name} exports no down Effect: every migration can be reverted.`]),
];

export const migrationProblems = (files: readonly MigrationFile[]): readonly string[] => {
  const named = files.flatMap((file) => {
    const id = NAME.exec(file.name)?.[1];

    return id === undefined ? [] : [{ id: Number(id), file }];
  });

  const byId = Array.groupBy(named, ({ id }) => String(id));
  const highest = Math.max(0, ...named.map(({ id }) => id));

  return [
    ...files.flatMap((file) =>
      NAME.test(file.name) ? [] : [`${file.name} is not named <4-digit id>_<snake_case_name>.ts.`],
    ),
    ...(highest === 0 ? [] : Array.range(1, highest)).flatMap((id) => {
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
    ...files.flatMap((file) => (NAME.test(file.name) ? exportProblems(file) : [])),
  ];
};
