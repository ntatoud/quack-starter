import { PgliteClient } from "@effect/sql-pglite";
import { assert, it, vi } from "@effect/vitest";
import { Duration, Effect, Layer, Schema, String, Tracer } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import { CamelCasePlugin } from "kysely";
import { expect, expectTypeOf } from "vite-plus/test";

import { executor, postgres } from "#/kysely.ts";

vi.setConfig({ testTimeout: 5000 });

const NoteId = Schema.String.pipe(Schema.brand("NoteId"));

type NoteId = typeof NoteId.Type;

function aNoteId(): NoteId {
  return NoteId.make(crypto.randomUUID());
}

interface Database {
  readonly notes: { readonly id: NoteId; readonly bodyText: string };
}

const db = postgres<Database>({ plugins: [new CamelCasePlugin()] });

// The client the server configures: snake_case columns, camelCase rows.
const Postgres = Layer.effectDiscard(
  Effect.gen(function* createNotes() {
    const sql = yield* SqlClient.SqlClient;

    yield* sql`CREATE TABLE notes (id text CONSTRAINT notes_pkey PRIMARY KEY, body_text text NOT NULL)`;
  }),
).pipe(
  Layer.provideMerge(
    PgliteClient.layer({
      transformQueryNames: String.camelToSnake,
      transformResultNames: String.snakeToCamel,
    }),
  ),
  Layer.orDie,
);

function insert(
  bodyText: string,
  id = aNoteId(),
): Effect.Effect<NoteId, SqlError, SqlClient.SqlClient> {
  return Effect.gen(function* insertNote() {
    const execute = yield* executor;
    yield* execute(db.insertInto("notes").values({ bodyText, id }));

    return id;
  });
}

function find(
  id: NoteId,
): Effect.Effect<readonly Database["notes"][], SqlError, SqlClient.SqlClient> {
  return executor.pipe(
    Effect.flatMap((execute) => execute(db.selectFrom("notes").selectAll().where("id", "=", id))),
  );
}

// PGlite starts Postgres compiled to WebAssembly: seconds alone, more beside the test files of every package.
it.layer(Postgres, { timeout: Duration.seconds(30) })("execute", (database) => {
  database.effect("runs the query on the SqlClient, with camelCase names on both sides", () =>
    Effect.gen(function* runsOnSqlClient() {
      const id = yield* insert("milk");

      assert.deepStrictEqual(yield* find(id), [{ bodyText: "milk", id }]);
    }),
  );

  database.effect("binds a value as a parameter, never as SQL", () =>
    Effect.gen(function* bindsParameter() {
      const bodyText = "'); DROP TABLE notes; --";
      const id = yield* insert(bodyText);

      assert.deepStrictEqual(yield* find(id), [{ bodyText, id }]);
    }),
  );

  database.effect("joins the transaction of its fiber", () =>
    Effect.gen(function* joinsTransaction() {
      const sql = yield* SqlClient.SqlClient;
      const id = aNoteId();

      const failsHalfway = insert("dropped with the transaction", id).pipe(
        Effect.andThen(Effect.fail("halfway")),
      );

      yield* sql.withTransaction(failsHalfway).pipe(Effect.ignore);

      assert.deepStrictEqual(yield* find(id), []);
    }),
  );

  database.effect("is traced as a sql template, with the text Kysely compiled", () =>
    Effect.gen(function* tracesSqlTemplate() {
      const tracer = yield* Effect.tracer;
      const queryTexts: unknown[] = [];

      const recording = Tracer.make({
        span: (options) => {
          const span = tracer.span(options);
          const attribute = span.attribute.bind(span);

          span.attribute = (key, value): void => {
            if (key === "db.query.text") queryTexts.push(value);
            attribute(key, value);
          };

          return span;
        },
      });

      yield* find(aNoteId()).pipe(Effect.withTracer(recording));

      assert.deepStrictEqual(queryTexts, ['select * from "notes" where "id" = $1']);
    }),
  );

  database.effect("types a write without returning as one that returns no rows", () =>
    Effect.gen(function* typesWriteWithoutReturning() {
      const execute = yield* executor;
      const rows = yield* execute(db.deleteFrom("notes").where("id", "=", aNoteId()));

      expectTypeOf(rows).toEqualTypeOf<readonly never[]>();
      assert.deepStrictEqual(rows, []);
    }),
  );

  database.effect("fails with the SqlError of the client, naming the constraint", () =>
    Effect.gen(function* namesConstraint() {
      const id = yield* insert("first");

      const execute = yield* executor;

      const error = yield* execute(db.insertInto("notes").values({ bodyText: "second", id })).pipe(
        Effect.flip,
      );

      assert.isTrue(
        error.reason._tag === "UniqueViolation" && error.reason.constraint === "notes_pkey",
      );
    }),
  );
});

// Every way Kysely runs a query asks its driver for a connection, which the compile-only driver refuses.
it("refuses Kysely's own execute, stream, and transaction, which would answer no rows", async () => {
  expect.hasAssertions();

  const query = db.selectFrom("notes").selectAll();
  const refused = /executor of @quack\/effect-kysely/u;

  await expect(query.execute()).rejects.toThrow(refused);
  await expect(query.stream().next()).rejects.toThrow(refused);
  await expect(
    db.transaction().execute(async (trx) => {
      await trx.selectFrom("notes").selectAll().execute();
    }),
  ).rejects.toThrow(refused);
});
