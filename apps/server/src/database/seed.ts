import { Api } from "@quack/contracts/api";
import { Authentication } from "@quack/contracts/identity/authentication";
import { devAccounts, devPassword } from "@quack/contracts/identity/dev-accounts";
import { Email, Role } from "@quack/contracts/identity/user";
import type { TimeZone } from "@quack/contracts/identity/user";
import { ConfigProvider, DateTime, Effect, Layer, Option, Redacted, Schema } from "effect";
import { Cookies, HttpClient, HttpClientRequest, HttpServer } from "effect/http";
import { HttpApiMiddleware, HttpApiTest } from "effect/http-api";
import { SqlClient, SqlSchema } from "effect/sql";

import type { DatabaseSettings } from "#/config.ts";
import { databaseAt, withoutPassword } from "#/database/database.ts";
import { MIGRATIONS_TABLE } from "#/database/rollback.ts";
import { ApiHandlers } from "#/modules/api/index.ts";
import { MailerMemory } from "#/modules/mail/index.ts";
import { seedTodos } from "#/modules/todos/index.ts";
import { seedDevAccount, seedUsers } from "#/modules/users/index.ts";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

const truncateTables = Effect.gen(function* truncateTables() {
  const sql = yield* SqlClient.SqlClient;

  const tables = yield* SqlSchema.findAll({
    Request: Schema.Void,
    Result: Schema.Struct({ tablename: Schema.String }),
    execute: () =>
      sql`SELECT tablename FROM pg_tables WHERE schemaname = current_schema() AND tablename <> ${MIGRATIONS_TABLE}`,
  })();

  if (tables.length === 0) return;
  yield* sql`TRUNCATE ${sql.csv(tables.map(({ tablename }) => sql`${sql(tablename)}`))} RESTART IDENTITY CASCADE`;
});

// The Api the seed calls in process, as a browser would. Signing up mails nothing and fetches no document, and the
// seed runs without PUBLIC_URL, which the Api reads when it is built: the links it would print go nowhere.
const NoHttpClient = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make(() => Effect.die("the seed fetches nothing")),
);

const SeedConfig = ConfigProvider.layerAdd(
  ConfigProvider.fromUnknown({ PUBLIC_URL: "http://localhost" }),
);

const SeedApi = ApiHandlers.pipe(
  Layer.provide([MailerMemory, NoHttpClient]),
  Layer.provideMerge(HttpServer.layerServices),
  Layer.provide(SeedConfig),
);

// As the clients of the testing module, which the seed, run outside tests, cannot import.
function withCookie(
  cookie: Option.Option<string>,
): Layer.Layer<HttpApiMiddleware.ForClient<Authentication>> {
  return HttpApiMiddleware.layerClient(Authentication, ({ next, request }) => {
    const sent = Option.match(cookie, {
      onNone: () => request,
      onSome: (value) => HttpClientRequest.setHeader(request, "cookie", value),
    });

    return next(sent);
  });
}

const password = Redacted.make(devPassword);

const paris: TimeZone = DateTime.zoneMakeNamedUnsafe("Europe/Paris");

const makeVisitor = Effect.provide(
  HttpApiTest.groups(Api, ["sessions"]),
  withCookie(Option.none()),
);

const clientWithSession = Effect.fn("clientWithSession")(function* withSession(response: {
  readonly cookies: Cookies.Cookies;
}) {
  const cookie = Cookies.getValue(response.cookies, "session").pipe(
    Option.map((token) => `session=${token}`),
  );

  return yield* HttpApiTest.groups(Api, ["sessions", "todos", "users"]).pipe(
    Effect.provide(withCookie(cookie)),
  );
});

/** Signs the dev account up through the Api, as a browser would, and answers a client with its Session. */
const signUpDevAccount = Effect.fn("signUpDevAccount")(function* signUpDevAccount(role: Role) {
  const visitor = yield* makeVisitor;

  const [user, response] = yield* visitor.sessions.signUp({
    payload: { email: Email.make(devAccounts[role]), password, timeZone: paris },
    responseMode: "decoded-and-response",
  });

  return { client: yield* clientWithSession(response), user };
});

// The dev accounts and their Todos go through the Api: the seed makes no state the Api can make.
const seedDevAccounts = Effect.forEach(
  Role.literals,
  (role) =>
    Effect.gen(function* runSeedDevAccounts() {
      const { user, client } = yield* signUpDevAccount(role);
      yield* seedDevAccount(client.users, user.id, role);
      yield* seedTodos(client.todos);
    }),
  { discard: true },
).pipe(Effect.provide(SeedApi));

const reset = Effect.gen(function* reset() {
  const sql = yield* SqlClient.SqlClient;
  yield* sql.withTransaction(
    truncateTables.pipe(Effect.andThen(seedUsers), Effect.andThen(seedDevAccounts), Effect.scoped),
  );
});

const NotLocalDatabase = Schema.TaggedStruct("NotLocalDatabase", { url: Schema.String });

export function isLocalDatabaseUrl(url: string): boolean {
  const parsed = URL.parse(url);

  return (
    parsed !== null &&
    ["postgres:", "postgresql:"].includes(parsed.protocol) &&
    LOCAL_HOSTS.has(parsed.hostname) &&
    // `libpq` lets a host parameter override the host of the URL.
    !parsed.searchParams.has("host") &&
    !parsed.searchParams.has("hostaddr")
  );
}

export type NotLocalDatabase = typeof NotLocalDatabase.Type;

export function notLocalDatabaseMessage(error: NotLocalDatabase): string {
  return `pnpm db:seed resets the database, so it runs on localhost or 127.0.0.1 only, not on ${error.url}.`;
}

export const seedDatabase = Effect.fn("seedDatabase")(function* seedDatabase(
  config: DatabaseSettings,
) {
  const url = Redacted.value(config.url);

  if (!isLocalDatabaseUrl(url)) {
    return yield* Effect.fail(NotLocalDatabase.make({ url: withoutPassword(url) }));
  }

  return yield* reset.pipe(Effect.provide(databaseAt(config)));
});
