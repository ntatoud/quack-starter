import { describe, expect, it, vi } from "vite-plus/test";

import { MigrationId } from "#/database/migration-files.ts";
import { checkRecorded, databaseFor, ownDatabaseName } from "#/dev/database-choice.ts";

vi.setConfig({ testTimeout: 5000 });

describe("ownDatabaseName()", () => {
  it("slugs the full branch name after quack_", () => {
    expect.hasAssertions();

    expect(ownDatabaseName("feat/postgres-database")).toBe("quack_feat_postgres_database");
  });

  it("lowercases, and joins every run of other characters into one underscore", () => {
    expect.hasAssertions();

    expect(ownDatabaseName("Fix/#42--Sign.In ")).toBe("quack_fix_42_sign_in");
  });

  it("keeps the first 63 characters, the longest name Postgres keeps", () => {
    expect.hasAssertions();

    const name = ownDatabaseName(`feat/${"a".repeat(80)}`);

    expect(name).toBe(`quack_feat_${"a".repeat(52)}`);
    expect(name).toHaveLength(63);
  });

  it("drops the underscores the cut leaves at the end", () => {
    expect.hasAssertions();

    expect(ownDatabaseName(`feat/${"a".repeat(51)}-b`)).toBe(`quack_feat_${"a".repeat(51)}`);
  });
});

const worktree = {
  branch: "feat/todos-due-date",
  defaultMigrations: ["0001_create_users.ts", "0002_create_todos.ts"],
  devDatabase: undefined,
};

function databaseWith(
  migrations: readonly string[],
  rest: Readonly<Partial<Parameters<typeof databaseFor>[number]>> = {},
): string {
  return databaseFor({ ...worktree, migrations, ...rest });
}

describe("databaseFor()", () => {
  it("gives the shared database to a branch with the migrations of the default branch", () => {
    expect.hasAssertions();

    expect(databaseWith(["0001_create_users.ts", "0002_create_todos.ts"])).toBe("quack");
  });

  it("gives the shared database to a branch that lacks migrations of the default branch", () => {
    expect.hasAssertions();

    expect(databaseWith(["0001_create_users.ts"])).toBe("quack");
  });

  it("gives a database of its own to a branch that adds a migration", () => {
    expect.hasAssertions();

    expect(
      databaseWith(["0001_create_users.ts", "0002_create_todos.ts", "0003_add_due_date.ts"]),
    ).toBe("quack_feat_todos_due_date");
  });

  it("gives a database of its own to a branch that renames a migration", () => {
    expect.hasAssertions();

    expect(databaseWith(["0001_create_users.ts", "0002_create_tasks.ts"])).toBe(
      "quack_feat_todos_due_date",
    );
  });

  it("gives a database of its own to a branch with migrations, when no default branch lists one", () => {
    expect.hasAssertions();

    expect(databaseWith(["0001_create_users.ts"], { defaultMigrations: [] })).toBe(
      "quack_feat_todos_due_date",
    );
  });

  it("gives a database of its own to any worktree with DEV_DATABASE=own", () => {
    expect.hasAssertions();

    expect(databaseWith(worktree.defaultMigrations, { devDatabase: "own" })).toBe(
      "quack_feat_todos_due_date",
    );
  });
});

describe("checkRecorded()", () => {
  const migrations = ["0001_create_users.ts", "0002_create_todos.ts"];

  it("finds nothing when every recorded migration is a file of the branch", () => {
    expect.hasAssertions();

    expect(
      checkRecorded({
        migrations,
        recorded: [{ id: MigrationId.make(1), name: "create_users" }],
      }),
    ).toStrictEqual({ behind: [], diverged: [] });
  });

  it("finds the branch behind when the database records a migration the branch lacks", () => {
    expect.hasAssertions();

    expect(
      checkRecorded({
        migrations,
        recorded: [
          { id: MigrationId.make(1), name: "create_users" },
          { id: MigrationId.make(2), name: "create_todos" },
          { id: MigrationId.make(3), name: "add_due_date" },
        ],
      }),
    ).toStrictEqual({ behind: [{ id: MigrationId.make(3), name: "add_due_date" }], diverged: [] });
  });

  it("finds the branches diverged when a recorded id names another file of the branch", () => {
    expect.hasAssertions();

    expect(
      checkRecorded({
        migrations,
        recorded: [
          { id: MigrationId.make(1), name: "create_users" },
          { id: MigrationId.make(2), name: "create_tasks" },
        ],
      }),
    ).toStrictEqual({
      behind: [],
      diverged: [{ file: "0002_create_todos.ts", id: 2, recorded: "create_tasks" }],
    });
  });
});
