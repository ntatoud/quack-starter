import { Effect, Result } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";

import { MigrationId } from "#/database/migration-files.ts";
import type { MigrationFile } from "#/database/migration-files.ts";
import { rollbackPlan } from "#/database/rollback.ts";

vi.setConfig({ testTimeout: 5000 });

function downOf(name: string): Effect.Effect<void> {
  return Effect.log(`down of ${name}`);
}

function file(name: string): MigrationFile {
  return {
    exports: { default: Effect.void, down: downOf(name) },
    name,
  };
}

const files = [
  file("0001_create_users.ts"),
  file("0002_create_sessions.ts"),
  file("0003_create_todos.ts"),
];

const applied = [
  { id: MigrationId.make(1), name: "create_users" },
  { id: MigrationId.make(2), name: "create_sessions" },
  { id: MigrationId.make(3), name: "create_todos" },
];

function reverted(plan: ReturnType<typeof rollbackPlan>): Result.Result<string[], string> {
  return plan.pipe(Result.map((steps) => steps.map(({ id, name }) => `${id}_${name}`)));
}

describe("rollbackPlan()", () => {
  it("reverts the latest applied migration only", () => {
    expect.hasAssertions();

    expect(reverted(rollbackPlan({ applied, files, to: undefined }))).toStrictEqual(
      Result.succeed(["3_create_todos"]),
    );
  });

  it("reverts every migration above the id of --to, latest first", () => {
    expect.hasAssertions();

    expect(reverted(rollbackPlan({ applied, files, to: 1 }))).toStrictEqual(
      Result.succeed(["3_create_todos", "2_create_sessions"]),
    );
  });

  it("reverts every migration with --to 0", () => {
    expect.hasAssertions();

    expect(reverted(rollbackPlan({ applied, files, to: 0 }))).toStrictEqual(
      Result.succeed(["3_create_todos", "2_create_sessions", "1_create_users"]),
    );
  });

  it("reverts nothing when --to is at or above the latest applied migration", () => {
    expect.hasAssertions();

    expect(reverted(rollbackPlan({ applied, files, to: 3 }))).toStrictEqual(Result.succeed([]));
  });

  it("reverts nothing when no migration is applied", () => {
    expect.hasAssertions();

    expect(reverted(rollbackPlan({ applied: [], files, to: undefined }))).toStrictEqual(
      Result.succeed([]),
    );
  });

  it("runs the down exported by the file of each migration", () => {
    expect.hasAssertions();

    const plan = rollbackPlan({ applied, files, to: 2 });
    expect(plan.pipe(Result.map((steps) => steps.map(({ down }) => down)))).toStrictEqual(
      Result.succeed([files[2]?.exports.down]),
    );
  });

  it("refuses an applied migration whose file is not there", () => {
    expect.hasAssertions();

    expect(rollbackPlan({ applied, files: files.slice(0, 2), to: undefined })).toStrictEqual(
      Result.fail(
        "Migration 3_create_todos is applied, but no file 0003_create_todos.ts holds it: check out the code that added it.",
      ),
    );
  });

  it("refuses a file that exports no down Effect", () => {
    expect.hasAssertions();

    expect(
      rollbackPlan({
        applied,
        files: [...files.slice(0, 2), { exports: {}, name: "0003_create_todos.ts" }],
        to: undefined,
      }),
    ).toStrictEqual(
      Result.fail("0003_create_todos.ts exports no down Effect: it cannot be reverted."),
    );
  });
});
