import { assert, describe, expect, it, vi } from "@effect/vitest";
import { Effect, Redacted } from "effect";
import { SqlClient } from "effect/sql";

import { databaseAt } from "#/database/database.ts";
import { isLocalDatabaseUrl, notLocalDatabaseMessage, seedDatabase } from "#/database/seed.ts";
import { testDatabaseUrl } from "#/modules/testing/index.ts";

vi.setConfig({ testTimeout: 5000 });

describe("isLocalDatabaseUrl()", () => {
  it("accepts a database on localhost or 127.0.0.1", () => {
    expect.hasAssertions();

    expect(
      [
        "postgres://quack:quack@127.0.0.1:54320/quack",
        "postgresql://quack@localhost/quack_feat_x",
      ].map((url) => isLocalDatabaseUrl(url)),
    ).toStrictEqual([true, true]);
  });

  it("refuses any other host, and what is not a postgres URL", () => {
    expect.hasAssertions();

    expect(
      [
        "postgres://quack:s3cret@db.example:5432/quack",
        "postgres://quack@localhost.example.com/quack",
        "postgres://quack@10.0.0.1/quack",
        "postgres:///quack?host=db.example",
        "http://localhost/quack",
        "localhost",
      ].every((url) => !isLocalDatabaseUrl(url)),
    ).toBe(true);
  });
});

describe("seedDatabase()", () => {
  it.effect(
    "refuses a database that is not local, with its password masked, connecting to nothing",
    () =>
      Effect.gen(function* refusesDatabaseNotLocal() {
        const message = yield* seedDatabase({
          maxConnections: 1,
          url: Redacted.make("postgres://quack:s3cret@db.example:5432/quack"),
        }).pipe(
          Effect.catchTag("NotLocalDatabase", (error) =>
            Effect.succeed(notLocalDatabaseMessage(error)),
          ),
        );

        assert.strictEqual(
          message,
          "pnpm db:seed resets the database, so it runs on localhost or 127.0.0.1 only, not on postgres://quack:***@db.example:5432/quack.",
        );
      }),
  );
});

// Read as the web app would show them: each dev account's Todos, oldest first.
const seededTodos = Effect.gen(function* seededTodos() {
  const sql = yield* SqlClient.SqlClient;

  return yield* sql<{
    readonly email: string;
    readonly title: string;
    readonly completed: boolean;
  }>`
    SELECT users.email, todos.title, todos.completed
    FROM todos JOIN users ON users.id = todos.owner_id
    ORDER BY users.email, todos.created_at, todos.id`;
});

function draftsOf(email: string): { completed: boolean; email: string; title: string }[] {
  return [
    { completed: true, email, title: "Read the README" },
    { completed: true, email, title: "Start Postgres with pnpm dev" },
    { completed: false, email, title: "Add a module, copied from todos" },
    { completed: false, email, title: "Rebrand the app in @quack/brand" },
    { completed: false, email, title: "Deploy the app" },
  ];
}

describe("seedDatabase on a local database", () => {
  // The seed spaces its Todos on the real clock, which orders them.
  it.live(
    "gives each dev account its Todos through the Api, some completed, and the same again at every run",
    () =>
      Effect.gen(function* givesEachDevAccount() {
        const config = { maxConnections: 1, url: Redacted.make(yield* testDatabaseUrl) };
        const expected = [...draftsOf("admin@quack.dev"), ...draftsOf("user@quack.dev")];

        yield* seedDatabase(config);
        const once = yield* seededTodos.pipe(Effect.provide(databaseAt(config)));
        yield* seedDatabase(config);
        const twice = yield* seededTodos.pipe(Effect.provide(databaseAt(config)));

        assert.deepStrictEqual(once, expected);
        assert.deepStrictEqual(twice, expected);
      }).pipe(Effect.scoped),
  );

  it.live(
    "seeds the dev accounts, admin@quack.dev the only Admin, and 100 other Users of every Status",
    () =>
      Effect.gen(function* seedsDevAccountsAdmin() {
        const config = { maxConnections: 1, url: Redacted.make(yield* testDatabaseUrl) };

        yield* seedDatabase(config);

        const users = yield* Effect.gen(function* users() {
          const sql = yield* SqlClient.SqlClient;

          return yield* sql<{
            readonly email: string;
            readonly role: string;
            readonly status: string;
          }>`SELECT email, role, status FROM users ORDER BY email`;
        }).pipe(Effect.provide(databaseAt(config)));

        assert.lengthOf(users, 102);
        assert.deepStrictEqual(
          users.filter(({ role }) => role === "admin").map(({ email }) => email),
          ["admin@quack.dev"],
        );
        assert.deepStrictEqual(
          users.filter(({ email }) => email.endsWith("@quack.dev")).map(({ status }) => status),
          ["active", "active"],
        );
        assert.deepStrictEqual([...new Set(users.map(({ status }) => status))].toSorted(), [
          "active",
          "invited",
          "suspended",
        ]);
      }).pipe(Effect.scoped),
  );
});
