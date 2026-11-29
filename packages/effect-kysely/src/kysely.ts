import { Effect } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import {
  DummyDriver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from "kysely";
import type {
  Compilable,
  DeleteResult,
  InsertResult,
  KyselyPlugin,
  MergeResult,
  UpdateResult,
} from "kysely";

// Kysely's own `execute` would run nothing and answer no rows: refuse it, so a query run without the executor fails at once.
function compileOnlyDriver() {
  return Object.assign(new DummyDriver(), {
    acquireConnection: (): never => {
      throw new Error(
        "This Kysely only builds queries: run one with the executor of @quack/effect-kysely/kysely.",
      );
    },
  });
}

/**
 * Queries run by `executor` on the `SqlClient`, not by a driver of Kysely: so a query joins the transaction of its
 * fiber, fails with a `SqlError`, and is traced as any `sql` template.
 */
export function postgres<Database>(
  options: { readonly plugins?: readonly KyselyPlugin[] } = {},
): Kysely<Database> {
  return new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: compileOnlyDriver,
      createIntrospector: (db) => new PostgresIntrospector(db),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
    plugins: [...(options.plugins ?? [])],
  });
}

/**
 * A row a query returns. A write without `returning` returns none: the `SqlClient` gives no count, which Kysely
 * types as an `InsertResult` or its kin.
 */
export type RowOf<Row> = [Row] extends [InsertResult | UpdateResult | DeleteResult | MergeResult]
  ? never
  : Row;

export type Execute = <Row>(
  query: Compilable<Row>,
) => Effect.Effect<readonly RowOf<Row>[], SqlError>;

/**
 * The `execute` of the `SqlClient` in context, read once where a Layer is built, as an adapter reads `sql`: a query
 * still runs in the transaction of the fiber that runs it.
 */
export const executor: Effect.Effect<Execute, never, SqlClient.SqlClient> =
  SqlClient.SqlClient.pipe(
    Effect.map((sql) => <Row>(query: Compilable<Row>) => {
      // The compiled text holds placeholders only: Kysely binds every value as a parameter.
      const { sql: text, parameters } = query.compile();

      return sql.unsafe<Row & object>(text, parameters) as Effect.Effect<
        readonly RowOf<Row>[],
        SqlError
      >;
    }),
  );
