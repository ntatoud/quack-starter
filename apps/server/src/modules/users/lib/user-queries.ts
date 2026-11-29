import { EmailAlreadyTaken } from "@quack/contracts/identity/identity-errors";
import { Email, Role, User, UserId } from "@quack/contracts/identity/user";
import { UserListQuery } from "@quack/contracts/users/users-api";
import type { UserOrder } from "@quack/contracts/users/users-api";
import { Effect, Option, Schema } from "effect";
import type { DateTime } from "effect";
import { executor } from "@quack/effect-kysely/kysely";
import { SqlSchema } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import { sql } from "kysely";
import type {
  Compilable,
  DeleteResult,
  Expression,
  ExpressionBuilder,
  InsertResult,
  OrderByItemBuilder,
  QueryCreator,
  SqlBool,
} from "kysely";
import { jsonBuildObject } from "kysely/helpers/postgres";

import { db, isStorableId } from "#/database/db.ts";
import type { Tables } from "#/database/db.ts";

const UserWithHash = Schema.Struct({ passwordHash: Schema.String, user: User });

const UserPage = Schema.Struct({ items: Schema.Array(User), total: Schema.Int });

function byStorableId<Success, Failure>(
  id: UserId,
  query: Effect.Effect<Success, Failure>,
  none: Success,
): Effect.Effect<Success> {
  if (!isStorableId(id)) return Effect.succeed(none);

  return Effect.orDie(query);
}

function ifStorableId<Failure>(
  id: UserId,
  query: Effect.Effect<void, Failure>,
): Effect.Effect<void> {
  if (!isStorableId(id)) {
    return Effect.void;
  }

  return Effect.orDie(query);
}

function escapeLike(text: string): string {
  return text.replaceAll(/[\\%_]/gu, String.raw`\$&`);
}

type UsersWithProfiles = ExpressionBuilder<Tables, "users" | "userProfiles">;

const usersWithProfiles = db
  .selectFrom("users")
  .leftJoin("userProfiles", "userProfiles.userId", "users.id");

// Built as the encoded User, so the contract's schema decodes it, Profile and dates included.
function userJson(eb: UsersWithProfiles) {
  return jsonBuildObject({
    createdAt: eb.ref("createdAt"),
    email: eb.ref("email"),
    id: eb.ref("users.id"),
    lastSignInAt: eb.ref("lastSignInAt"),
    onboardedAt: eb.ref("onboardedAt"),
    profile: sql<
      (typeof User.Encoded)["profile"]
    >`case when ${eb.ref("userProfiles.userId")} is null then null else ${jsonBuildObject({
      avatarUrl: eb.ref("avatarUrl"),
      country: eb.ref("country"),
      firstName: eb.ref("firstName"),
      jobTitle: eb.ref("jobTitle"),
      lastName: eb.ref("lastName"),
      team: eb.ref("team"),
    })} end`,
    role: eb.ref("role"),
    status: eb.ref("status"),
    timeZone: eb.ref("timeZone"),
  });
}

const sortKeys: Record<UserOrder, readonly ((eb: UsersWithProfiles) => Expression<unknown>)[]> = {
  country: [(eb) => eb.ref("country")],
  createdAt: [(eb) => eb.ref("createdAt")],
  email: [(eb) => eb.ref("email")],
  lastSignInAt: [(eb) => eb.ref("lastSignInAt")],
  name: [(eb) => eb.fn("lower", ["lastName"]), (eb) => eb.fn("lower", ["firstName"])],
  onboardedAt: [(eb) => eb.ref("onboardedAt")],
  role: [(eb) => eb.ref("role")],
  status: [(eb) => eb.ref("status")],
  team: [(eb) => eb.ref("team")],
};

// Either way, a User with no value sorts last.
function order(ob: OrderByItemBuilder, direction: "asc" | "desc"): OrderByItemBuilder {
  if (direction === "asc") return ob.asc().nullsLast();

  return ob.desc().nullsLast();
}

function findUser(where: (eb: UsersWithProfiles) => Expression<SqlBool>) {
  return usersWithProfiles.select((eb) => [userJson(eb).as("user"), "passwordHash"]).where(where);
}

// Writes the Profile of the User the statement wrote, whose id the `written` CTE returns.
function writeProfile(
  written: QueryCreator<Tables & { written: { id: UserId } }>,
  { profile }: typeof User.Encoded,
): Compilable<DeleteResult | InsertResult> {
  if (profile === null) {
    return written
      .deleteFrom("userProfiles")
      .where("userId", "in", (eb) => eb.selectFrom("written").select("id"));
  }

  return written
    .insertInto("userProfiles")
    .columns(["userId", "firstName", "lastName", "avatarUrl", "jobTitle", "team", "country"])
    .expression((creator) =>
      creator
        .selectFrom("written")
        .select((eb) => [
          "id",
          eb.val(profile.firstName).as("firstName"),
          eb.val(profile.lastName).as("lastName"),
          eb.val(profile.avatarUrl).as("avatarUrl"),
          eb.val(profile.jobTitle).as("jobTitle"),
          eb.val(profile.team).as("team"),
          eb.val(profile.country).as("country"),
        ]),
    )
    .onConflict((conflict) =>
      conflict.column("userId").doUpdateSet((eb) => ({
        avatarUrl: eb.ref("excluded.avatarUrl"),
        country: eb.ref("excluded.country"),
        firstName: eb.ref("excluded.firstName"),
        jobTitle: eb.ref("excluded.jobTitle"),
        lastName: eb.ref("excluded.lastName"),
        team: eb.ref("excluded.team"),
      })),
    );
}

// The one SqlError that is no defect: another User has the email.
function failIfEmailTaken(
  write: Effect.Effect<void, SqlError | Schema.SchemaError>,
): Effect.Effect<void, EmailAlreadyTaken> {
  return write.pipe(
    Effect.catchTags({
      SchemaError: Effect.die,
      SqlError: (error) => {
        if (
          error.reason._tag === "UniqueViolation" &&
          error.reason.constraint === "users_email_key"
        ) {
          return Effect.fail(EmailAlreadyTaken.make({}));
        }

        return Effect.die(error);
      },
    }),
  );
}

/**
 * The queries of the Users table, read from the `SqlClient` once. The Users service runs them, and the testing module
 * stores Users with them, of a Role or Status no endpoint gives at once.
 */
export const userQueries = Effect.gen(function* userQueries() {
  const execute = yield* executor;

  const selectById = SqlSchema.findOneOption({
    Request: UserId,
    Result: UserWithHash,
    execute: (id) => execute(findUser((eb) => eb("users.id", "=", id))),
  });

  const selectByEmail = SqlSchema.findOneOption({
    Request: Email,
    Result: UserWithHash,
    execute: (email) => execute(findUser((eb) => eb("email", "=", email))),
  });

  // The total comes from every matching row, so a page past the last one still has it.
  const selectPage = SqlSchema.findOne({
    Request: Schema.toType(UserListQuery),
    Result: UserPage,
    execute: ({ page, pageSize, orderBy, dir, search = "", status, role, team, onboarded }) => {
      const pattern = `%${escapeLike(search)}%`;

      function matches(eb: UsersWithProfiles): Expression<SqlBool> {
        const fullName = sql<string>`${eb.ref("firstName")} || ' ' || ${eb.ref("lastName")}`;

        // A filter the query leaves unset is `false`, and left out.
        const filters = [
          search !== "" && eb.or([eb("email", "ilike", pattern), eb(fullName, "ilike", pattern)]),
          status !== undefined && eb("status", "=", status),
          role !== undefined && eb("role", "=", role),
          team !== undefined && eb("team", "=", team),
          onboarded === true && eb("onboardedAt", "is not", null),
          onboarded === false && eb("onboardedAt", "is", null),
        ];

        return eb.and(filters.filter((filter) => filter !== false));
      }

      const keys = [
        ...sortKeys[orderBy].map((key) => ({ direction: dir, key })),
        {
          direction: "asc" as const,
          key: (eb: UsersWithProfiles): Expression<string> => eb.ref("email"),
        },
      ];

      let pageQuery = usersWithProfiles.select("users.id").where(matches);

      for (const { key, direction } of keys) {
        pageQuery = pageQuery.orderBy(key, (ob) => order(ob, direction));
      }

      const pageIds = pageQuery.limit(pageSize).offset((page - 1) * pageSize);

      return execute(
        db.selectNoFrom(() => [
          usersWithProfiles
            .select((eb) => eb.cast<number>(eb.fn.countAll(), "integer").as("count"))
            .where(matches)
            .as("total"),
          usersWithProfiles
            .select((eb) => {
              let items = eb.fn.jsonAgg(userJson(eb));

              for (const { key, direction } of keys) {
                items = items.orderBy(key, (ob) => order(ob, direction));
              }

              return eb.fn.coalesce(items, sql<[]>`'[]'`).as("items");
            })
            .where("users.id", "in", pageIds)
            .as("items"),
        ]),
      );
    },
  });

  const insertUser = SqlSchema.void({
    Request: UserWithHash,
    execute: ({ user, passwordHash }) =>
      execute(
        writeProfile(
          db.with("written", (query) =>
            query
              .insertInto("users")
              .values({
                createdAt: user.createdAt,
                email: user.email,
                id: user.id,
                lastSignInAt: user.lastSignInAt,
                onboardedAt: user.onboardedAt,
                passwordHash,
                role: user.role,
                status: user.status,
                timeZone: user.timeZone,
              })
              .returning("id"),
          ),
          user,
        ),
      ),
  });

  const updateUser = SqlSchema.void({
    Request: User,
    execute: (user) =>
      execute(
        writeProfile(
          db.with("written", (query) =>
            query
              .updateTable("users")
              .set({
                createdAt: user.createdAt,
                lastSignInAt: user.lastSignInAt,
                onboardedAt: user.onboardedAt,
                role: user.role,
                status: user.status,
                timeZone: user.timeZone,
              })
              .where("id", "=", user.id)
              .returning("id"),
          ),
          user,
        ),
      ),
  });

  const updatePasswordHash = SqlSchema.void({
    Request: Schema.Struct({ id: UserId, passwordHash: Schema.String }),
    execute: ({ id, passwordHash }) =>
      execute(db.updateTable("users").set({ passwordHash }).where("id", "=", id)),
  });

  const updateLastSignInAt = SqlSchema.void({
    Request: Schema.Struct({ at: Schema.DateTimeUtcFromDate, id: UserId }),
    execute: ({ id, at }) =>
      execute(db.updateTable("users").set({ lastSignInAt: at }).where("id", "=", id)),
  });

  const updateRole = SqlSchema.void({
    Request: Schema.Struct({ id: UserId, role: Role }),
    execute: ({ id, role }) => execute(db.updateTable("users").set({ role }).where("id", "=", id)),
  });

  const updateEmail = SqlSchema.void({
    Request: Schema.Struct({ email: Email, id: UserId }),
    execute: ({ id, email }) =>
      execute(db.updateTable("users").set({ email }).where("id", "=", id)),
  });

  // The Profile, the Todos, and the Sessions of the User go with them (`ON DELETE CASCADE`).
  const deleteUser = SqlSchema.findAll({
    Request: UserId,
    Result: Schema.Struct({ id: UserId }),
    execute: (id) => execute(db.deleteFrom("users").where("id", "=", id).returning("id")),
  });

  return {
    create: Effect.fn("userQueries.create")(function* create(user: User, passwordHash: string) {
      yield* failIfEmailTaken(insertUser({ passwordHash, user }));
    }),
    findAll: Effect.fn("userQueries.findAll")((query: UserListQuery) =>
      selectPage(query).pipe(Effect.orDie),
    ),
    findByEmail: Effect.fn("userQueries.findByEmail")((email: Email) =>
      selectByEmail(email).pipe(Effect.orDie),
    ),
    findById: Effect.fn("userQueries.findById")((id: UserId) =>
      byStorableId(
        id,
        selectById(id).pipe(Effect.map((found) => found.pipe(Option.map(({ user }) => user)))),
        Option.none(),
      ),
    ),
    /** Says whether there was a User to remove. */
    remove: Effect.fn("userQueries.remove")((id: UserId) =>
      byStorableId(
        id,
        deleteUser(id).pipe(Effect.map((removed: readonly unknown[]) => removed.length > 0)),
        false,
      ),
    ),
    setEmail: Effect.fn("userQueries.setEmail")((id: UserId, email: Email) =>
      failIfEmailTaken(updateEmail({ email, id })),
    ),
    // The one column a sign-in changes: a whole row read before the password check would bring back what an
    // Admin changed meanwhile, such as a suspension.
    setLastSignInAt: Effect.fn("userQueries.setLastSignInAt")((id: UserId, at: DateTime.Utc) =>
      updateLastSignInAt({ at, id }).pipe(Effect.orDie),
    ),
    setPasswordHash: Effect.fn("userQueries.setPasswordHash")((id: UserId, passwordHash: string) =>
      ifStorableId(id, updatePasswordHash({ id, passwordHash })),
    ),
    setRole: Effect.fn("userQueries.setRole")((id: UserId, role: Role) =>
      ifStorableId(id, updateRole({ id, role })),
    ),
    update: Effect.fn("userQueries.update")((user: User) => updateUser(user).pipe(Effect.orDie)),
  };
});
