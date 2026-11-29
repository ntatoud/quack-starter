import { NodeServices } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { describe, expect, vi } from "vite-plus/test";

import {
  loadMigrationFiles,
  migrationProblems,
  migrationsDirectory,
} from "#/database/migration-files.ts";
import type { MigrationFile } from "#/database/migration-files.ts";

vi.setConfig({ testTimeout: 5000 });

function migration(name: string): MigrationFile {
  return {
    exports: { default: Effect.void, down: Effect.void },
    name,
  };
}

describe("migrationProblems()", () => {
  it("accepts ids that run from 1 with no gap", () => {
    expect.hasAssertions();

    expect(
      migrationProblems([
        migration("0002_create_sessions.ts"),
        migration("0001_create_users.ts"),
        migration("0003_create_todos.ts"),
      ]),
    ).toStrictEqual([]);
  });

  it("accepts no migration at all", () => {
    expect.hasAssertions();

    expect(migrationProblems([])).toStrictEqual([]);
  });

  it("reports a gap in the ids", () => {
    expect.hasAssertions();

    expect(
      migrationProblems([migration("0001_create_users.ts"), migration("0003_create_todos.ts")]),
    ).toStrictEqual(["Migration 2 is missing: the ids must run from 1 with no gap."]);
  });

  it("reports ids that do not start at 1", () => {
    expect.hasAssertions();

    expect(migrationProblems([migration("0002_create_users.ts")])).toStrictEqual([
      "Migration 1 is missing: the ids must run from 1 with no gap.",
    ]);
  });

  it("reports two migrations with the same id", () => {
    expect.hasAssertions();

    expect(
      migrationProblems([
        migration("0001_create_users.ts"),
        migration("0002_create_sessions.ts"),
        migration("0002_create_todos.ts"),
      ]),
    ).toStrictEqual([
      "Migration 2 is used by 0002_create_sessions.ts and 0002_create_todos.ts: each id belongs to one migration.",
    ]);
  });

  it("reports a migration without a down", () => {
    expect.hasAssertions();

    expect(
      migrationProblems([{ exports: { default: Effect.void }, name: "0001_create_users.ts" }]),
    ).toStrictEqual([
      "0001_create_users.ts exports no down Effect: every migration can be reverted.",
    ]);
  });

  it("reports a migration without an up", () => {
    expect.hasAssertions();

    expect(
      migrationProblems([{ exports: { down: Effect.void }, name: "0001_create_users.ts" }]),
    ).toStrictEqual(["0001_create_users.ts exports no default Effect: it is the migration's up."]);
  });

  it("reports a file whose name the migrator would not read as a migration", () => {
    expect.hasAssertions();

    expect(migrationProblems([migration("1_create_users.ts")])).toStrictEqual([
      "1_create_users.ts is not named <4-digit id>_<snake_case_name>.ts.",
    ]);
  });

  it("reports a file in another format, which the check could not read", () => {
    expect.hasAssertions();

    expect(
      migrationProblems([
        migration("0001_create_users.ts"),
        { exports: {}, name: "0002_create_todos.js" },
      ]),
    ).toStrictEqual(["0002_create_todos.js is not named <4-digit id>_<snake_case_name>.ts."]);
  });
});

describe("the migrations of the server", () => {
  it.effect("run from 1 with no gap, and each one can be reverted", () =>
    Effect.gen(function* migrationsRun() {
      const files = yield* loadMigrationFiles(migrationsDirectory);

      expect(migrationProblems(files)).toStrictEqual([]);
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});
