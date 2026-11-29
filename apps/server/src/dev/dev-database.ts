import { PgClient } from "@effect/sql-pg";
import { Effect, Path, Redacted, Schema, String } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { SqlClient } from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

import { migrationFileNames, migrationsDirectory } from "#/database/migration-files.ts";
import { appliedMigrations, migrationsTableExists } from "#/database/rollback.ts";
import type { AppliedMigration } from "#/database/rollback.ts";
import { seedDatabase } from "#/database/seed.ts";
import { checkRecorded, databaseFor, Divergence, sharedDatabase } from "#/dev/database-choice.ts";

const serverUrl = "postgres://quack:quack@127.0.0.1:54320";

const DockerNotRunning = Schema.TaggedStruct("DockerNotRunning", {});

const dockerNotRunningMessage =
  "Docker does not run: start Docker (Docker Desktop or OrbStack), then run pnpm dev again.";

const PostgresDidNotStart = Schema.TaggedStruct("PostgresDidNotStart", {
  exitCode: Schema.Int,
});

type PostgresDidNotStart = typeof PostgresDidNotStart.Type;

function postgresDidNotStartMessage(error: PostgresDidNotStart): string {
  return `docker compose could not start Postgres (exit code ${error.exitCode}): see its output above.`;
}

const MigrationsDiverged = Schema.TaggedStruct("MigrationsDiverged", {
  database: Schema.String,
  divergences: Schema.Array(Divergence),
});

type MigrationsDiverged = typeof MigrationsDiverged.Type;

function wayOut(database: string): string {
  if (database === sharedDatabase) {
    return "renumber the branch's migrations after those of the default branch, or set DEV_DATABASE=own";
  }

  return `drop the database ${database}, which the launcher then creates again empty`;
}

function migrationsDivergedMessage(error: MigrationsDiverged): string {
  const clashes = error.divergences
    .map(
      ({ id, recorded, file }) =>
        `migration ${id} is recorded as ${recorded}, the branch has ${file}`,
    )
    .join("; ");

  return `The database ${error.database} and this branch have diverged: ${clashes}. To start, ${wayOut(error.database)}.`;
}

function usingDatabaseMessage(name: string): string {
  if (name === sharedDatabase) return `Using the shared database ${name}`;

  return `Using the database ${name} of this worktree: its branch adds migrations, or DEV_DATABASE=own`;
}

// A database no migration ran on has no migrations table yet.
const recordedMigrations: Effect.Effect<
  readonly AppliedMigration[],
  SqlError | Schema.SchemaError,
  SqlClient
> = Effect.gen(function* recordedMigrations() {
  if (!(yield* migrationsTableExists)) return [];

  return yield* appliedMigrations;
});

const repoRoot = Path.Path.pipe(
  Effect.map((path) => path.resolve(import.meta.dirname, "../../../..")),
);

const commandNotFound = ChildProcessSpawner.ExitCode(127);

// `portless compose` routes the inbox of Mailpit to https://mailpit.quack.localhost, on a free port. It has to
// start the containers every time: a plain `docker compose up` recreates them with the ports of compose.yaml.
const composeUp = Effect.fn("composeUp")(function* composeUpCommand(
  env: Readonly<Record<string, string | undefined>>,
) {
  const path = yield* Path.Path;
  const composeFile = path.join(yield* repoRoot, "compose.yaml");
  const { PORTLESS } = env;

  const args = ["compose", "-f", composeFile, "up", "-d", "--wait"];
  const options = { stderr: "inherit", stdout: "inherit" } as const;

  if (PORTLESS === "0") return ChildProcess.make("docker", args, options);

  return ChildProcess.make("portless", args, options);
});

function git(
  args: readonly string[],
): Effect.Effect<readonly string[], never, ChildProcessSpawner.ChildProcessSpawner | Path.Path> {
  return Effect.gen(function* gitLines() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* repoRoot;

    return yield* spawner.lines(
      ChildProcess.make("git", ["-C", root, ...args], { stderr: "ignore" }),
    );
  }).pipe(
    Effect.map((lines: readonly string[]) => lines.filter((line) => line !== "")),
    Effect.orElseSucceed((): readonly string[] => []),
  );
}

const worktreeBranch = Effect.gen(function* branchOrFolder() {
  const path = yield* Path.Path;
  const [branch] = yield* git(["symbolic-ref", "--short", "-q", "HEAD"]);

  return branch ?? path.basename(yield* repoRoot);
});

const defaultBranchMigrations = Effect.gen(function* defaultBranchMigrations() {
  const known = yield* git(["rev-parse", "--verify", "-q", "origin/HEAD"]);

  if (known.length === 0) {
    yield* Effect.logWarning(
      "origin/HEAD is not known, so every migration counts as new: run git remote set-head origin --auto",
    );

    return [];
  }

  const path = yield* Path.Path;

  return yield* git([
    "ls-tree",
    "--name-only",
    `origin/HEAD:${path.relative(yield* repoRoot, migrationsDirectory)}`,
  ]);
});

const branchMigrations = Effect.orDie(migrationFileNames(migrationsDirectory));

const chooseDatabase = Effect.fn("chooseDatabase")(function* chooseDatabase(
  env: Readonly<Record<string, string | undefined>>,
) {
  const migrations = yield* branchMigrations;
  const { DEV_DATABASE } = env;

  const name = databaseFor({
    branch: yield* worktreeBranch,
    defaultMigrations: yield* defaultBranchMigrations,
    devDatabase: DEV_DATABASE,
    migrations,
  });

  yield* Effect.logInfo(usingDatabaseMessage(name));

  return { migrations, name };
});

function onServer(
  database: string,
): <Success, Failure, Requirements>(
  effect: Effect.Effect<Success, Failure, Requirements>,
) => Effect.Effect<
  Success,
  Failure | SqlError,
  Exclude<Requirements, SqlClient | PgClient.PgClient>
> {
  return Effect.provide(
    PgClient.layer({
      transformResultNames: String.snakeToCamel,
      url: Redacted.make(`${serverUrl}/${database}`),
    }),
  );
}

const checkMigrationsRecorded = Effect.fn("checkMigrationsRecorded")(
  function* checkMigrationsRecorded(database: string, migrations: readonly string[]) {
    const recorded = yield* recordedMigrations;
    const { behind, diverged } = checkRecorded({ migrations, recorded });

    if (diverged.length > 0) {
      return yield* Effect.fail(MigrationsDiverged.make({ database, divergences: diverged }));
    }

    if (behind.length === 0) {
      return yield* Effect.void;
    }

    return yield* Effect.logWarning(
      `The database ${database} records migrations this branch lacks: ${behind
        .map(({ id, name }) => `${id}_${name}`)
        .join(", ")}. Rebase the branch on the default branch to catch up.`,
    );
  },
  (effect, database) => effect.pipe(onServer(database), Effect.scoped),
);

function recordsNoMigration(
  database: string,
): Effect.Effect<boolean, SqlError | Schema.SchemaError> {
  return recordedMigrations.pipe(
    Effect.map((recorded) => recorded.length === 0),
    onServer(database),
    Effect.scoped,
  );
}

function createDatabaseIfMissing(name: string): Effect.Effect<void, SqlError> {
  return Effect.gen(function* runCreateDatabaseIfMissing() {
    const sql = yield* SqlClient;

    const exists = sql`SELECT 1 FROM pg_database WHERE datname = ${name}`.pipe(
      Effect.map((rows) => rows.length > 0),
    );

    if (yield* exists) return;
    yield* Effect.logInfo(`Creating the database ${name}`);
    // Another worktree may create it at the same moment: then it exists, and that is enough.
    yield* sql`CREATE DATABASE ${sql(name)}`.pipe(
      Effect.catch((error) =>
        exists.pipe(
          Effect.filterOrFail(
            (created) => created,
            () => error,
          ),
        ),
      ),
    );
  }).pipe(onServer("postgres"), Effect.scoped);
}

export const startPostgres = Effect.fn("startPostgres")(function* startPostgres(
  env: Readonly<Record<string, string | undefined>>,
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const exitCode = yield* composeUp(env).pipe(
    Effect.flatMap((command) => spawner.exitCode(command)),
    Effect.orElseSucceed(() => commandNotFound),
  );

  if (exitCode === 0) return yield* Effect.void;

  const dockerRuns = yield* spawner
    .exitCode(ChildProcess.make("docker", ["info"], { stderr: "ignore", stdout: "ignore" }))
    .pipe(
      Effect.map((code) => code === 0),
      Effect.orElseSucceed(() => false),
    );

  if (dockerRuns) {
    return yield* Effect.fail(PostgresDidNotStart.make({ exitCode }));
  }

  return yield* Effect.fail(DockerNotRunning.make({}));
});

export const devDatabaseUrl = Effect.fn("devDatabaseUrl")(function* devDatabaseUrl(
  env: Readonly<Record<string, string | undefined>>,
  { seed }: { readonly seed: boolean },
) {
  const { DATABASE_URL: given } = env;

  if (given !== undefined && given !== "") return given;
  yield* startPostgres(env);
  const { name, migrations } = yield* chooseDatabase(env);
  yield* createDatabaseIfMissing(name);
  yield* checkMigrationsRecorded(name, migrations);
  const url = `${serverUrl}/${name}`;

  // Just created, or rolled back to 0: either way it holds no data to keep.
  if (seed && (yield* recordsNoMigration(name))) {
    yield* seedDatabase({ maxConnections: 1, url: Redacted.make(url) });
  }

  return url;
});

/** `devDatabaseUrl` for a launcher: what stops it ends the process with a message that says what to do. */
export function devDatabaseUrlOrDie(
  env: Readonly<Record<string, string | undefined>>,
  options: { readonly seed: boolean },
): Effect.Effect<
  Effect.Success<ReturnType<typeof devDatabaseUrl>>,
  Exclude<
    Effect.Error<ReturnType<typeof devDatabaseUrl>>,
    { readonly _tag: "DockerNotRunning" | "MigrationsDiverged" | "PostgresDidNotStart" }
  >,
  Effect.Services<ReturnType<typeof devDatabaseUrl>>
> {
  return devDatabaseUrl(env, options).pipe(
    Effect.catchTags({
      DockerNotRunning: () => Effect.die(dockerNotRunningMessage),
      MigrationsDiverged: (diverged) => Effect.die(migrationsDivergedMessage(diverged)),
      PostgresDidNotStart: (failed) => Effect.die(postgresDidNotStartMessage(failed)),
    }),
  );
}

export { serverUrl };
