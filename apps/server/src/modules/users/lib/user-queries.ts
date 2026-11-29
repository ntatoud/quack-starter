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
  Expression,
  ExpressionBuilder,
  OrderByItemBuilder,
  QueryCreator,
  SqlBool,
} from "kysely";
import { jsonBuildObject } from "kysely/helpers/postgres";

import { db, isStorableId } from "#/database/db.ts";
import type { Tables } from "#/database/db.ts";

const UserWithHash = Schema.Struct({ user: User, passwordHash: Schema.String });

const UserPage = Schema.Struct({ items: Schema.Array(User), total: Schema.Int });

const byStorableId = <A, E>(id: UserId, query: Effect.Effect<A, E>, none: A): Effect.Effect<A> =>
  isStorableId(id) ? Effect.orDie(query) : Effect.succeed(none);

function ifStorableId<Failure>(
  id: UserId,
  query: Effect.Effect<void, Failure>,
): Effect.Effect<void> {
  if (!isStorableId(id)) {
    return Effect.void;
  }

  return Effect.orDie(query);
}

const escapeLike = (text: string) => text.replaceAll(/[\\%_]/gu, String.raw`\$&`);

type UsersWithProfiles = ExpressionBuilder<Tables, "users" | "userProfiles">;

const usersWithProfiles = db
  .selectFrom("users")
  .leftJoin("userProfiles", "userProfiles.userId", "users.id");

// Built as the encoded User, so the contract's schema decodes it, Profile and dates included.
const userJson = (eb: UsersWithProfiles) =>
  jsonBuildObject({
    id: eb.ref("users.id"),
    email: eb.ref("email"),
    role: eb.ref("role"),
    status: eb.ref("status"),
    createdAt: eb.ref("createdAt"),
    lastSignInAt: eb.ref("lastSignInAt"),
    onboardedAt: eb.ref("onboardedAt"),
    timeZone: eb.ref("timeZone"),
    profile: eb
      .case()
      .when("userProfiles.userId", "is", null)
      .then(null)
      .else(
        jsonBuildObject({
          firstName: eb.ref("firstName"),
          lastName: eb.ref("lastName"),
          avatarUrl: eb.ref("avatarUrl"),
          jobTitle: eb.ref("jobTitle"),
          team: eb.ref("team"),
          country: eb.ref("country"),
        }),
      )
      .end(),
  });

const sortKeys: Record<UserOrder, readonly ((eb: UsersWithProfiles) => Expression<unknown>)[]> = {
  email: [(eb) => eb.ref("email")],
  name: [(eb) => eb.fn("lower", ["lastName"]), (eb) => eb.fn("lower", ["firstName"])],
  role: [(eb) => eb.ref("role")],
  status: [(eb) => eb.ref("status")],
  team: [(eb) => eb.ref("team")],
  country: [(eb) => eb.ref("country")],
  createdAt: [(eb) => eb.ref("createdAt")],
  lastSignInAt: [(eb) => eb.ref("lastSignInAt")],
  onboardedAt: [(eb) => eb.ref("onboardedAt")],
};

// Either way, a User with no value sorts last.
const order = (ob: OrderByItemBuilder, direction: "asc" | "desc") =>
  direction === "asc" ? ob.asc().nullsLast() : ob.desc().nullsLast();

const findUser = (where: (eb: UsersWithProfiles) => Expression<SqlBool>) =>
  usersWithProfiles.select((eb) => [userJson(eb).as("user"), "passwordHash"]).where(where);

// Writes the Profile of the User the statement wrote, whose id the `written` CTE returns.
const writeProfile = (
  written: QueryCreator<Tables & { written: { id: string } }>,
  { profile }: typeof User.Encoded,
) =>
  profile === null
    ? written
        .deleteFrom("userProfiles")
        .where("userId", "in", (eb) => eb.selectFrom("written").select("id"))
    : written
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
            firstName: eb.ref("excluded.firstName"),
            lastName: eb.ref("excluded.lastName"),
            avatarUrl: eb.ref("excluded.avatarUrl"),
            jobTitle: eb.ref("excluded.jobTitle"),
            team: eb.ref("excluded.team"),
            country: eb.ref("excluded.country"),
          })),
        );

// The one SqlError that is no defect: another User has the email.
const failIfEmailTaken = (write: Effect.Effect<void, SqlError | Schema.SchemaError>) =>
  write.pipe(
    Effect.catchTags({
      SqlError: (error) =>
        error.reason._tag === "UniqueViolation" && error.reason.constraint === "users_email_key"
          ? Effect.fail(EmailAlreadyTaken.make({}))
          : Effect.die(error),
      SchemaError: Effect.die,
    }),
  );

/**
 * The queries of the Users table, read from the `SqlClient` once. The Users service runs them, and the testing module
 * stores Users with them, of a Role or Status no endpoint gives at once.
 */
export const userQueries = Effect.gen(function* () {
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

      const matches = (eb: UsersWithProfiles) =>
        eb.and([
          ...(search === ""
            ? []
            : [
                eb.or([
                  eb("email", "ilike", pattern),
                  eb(
                    sql<string>`${eb.ref("firstName")} || ' ' || ${eb.ref("lastName")}`,
                    "ilike",
                    pattern,
                  ),
                ]),
              ]),
          ...(status === undefined ? [] : [eb("status", "=", status)]),
          ...(role === undefined ? [] : [eb("role", "=", role)]),
          ...(team === undefined ? [] : [eb("team", "=", team)]),
          ...(onboarded === undefined
            ? []
            : [eb("onboardedAt", onboarded ? "is not" : "is", null)]),
        ]);

      const keys = [
        ...sortKeys[orderBy].map((key) => ({ key, direction: dir })),
        { key: (eb: UsersWithProfiles) => eb.ref("email"), direction: "asc" as const },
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
                id: user.id,
                email: user.email,
                passwordHash,
                role: user.role,
                status: user.status,
                createdAt: user.createdAt,
                lastSignInAt: user.lastSignInAt,
                onboardedAt: user.onboardedAt,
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
                role: user.role,
                status: user.status,
                createdAt: user.createdAt,
                lastSignInAt: user.lastSignInAt,
                onboardedAt: user.onboardedAt,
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
    Request: Schema.Struct({ id: UserId, at: Schema.DateTimeUtcFromDate }),
    execute: ({ id, at }) =>
      execute(db.updateTable("users").set({ lastSignInAt: at }).where("id", "=", id)),
  });

  const updateRole = SqlSchema.void({
    Request: Schema.Struct({ id: UserId, role: Role }),
    execute: ({ id, role }) => execute(db.updateTable("users").set({ role }).where("id", "=", id)),
  });

  const updateEmail = SqlSchema.void({
    Request: Schema.Struct({ id: UserId, email: Email }),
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
    create: Effect.fn("userQueries.create")(function* (user: User, passwordHash: string) {
      yield* failIfEmailTaken(insertUser({ user, passwordHash }));
    }),
    update: Effect.fn("userQueries.update")((user: User) => updateUser(user).pipe(Effect.orDie)),
    setPasswordHash: Effect.fn("userQueries.setPasswordHash")((id: UserId, passwordHash: string) =>
      ifStorableId(id, updatePasswordHash({ id, passwordHash })),
    ),
    // The one column a sign-in changes: a whole row read before the password check would bring back what an
    // Admin changed meanwhile, such as a suspension.
    setLastSignInAt: Effect.fn("userQueries.setLastSignInAt")((id: UserId, at: DateTime.Utc) =>
      updateLastSignInAt({ id, at }).pipe(Effect.orDie),
    ),
    setRole: Effect.fn("userQueries.setRole")((id: UserId, role: Role) =>
      ifStorableId(id, updateRole({ id, role })),
    ),
    setEmail: Effect.fn("userQueries.setEmail")((id: UserId, email: Email) =>
      failIfEmailTaken(updateEmail({ id, email })),
    ),
    /** Says whether there was a User to remove. */
    remove: Effect.fn("userQueries.remove")((id: UserId) =>
      byStorableId(id, deleteUser(id).pipe(Effect.map((removed) => removed.length > 0)), false),
    ),
    findById: Effect.fn("userQueries.findById")((id: UserId) =>
      byStorableId(
        id,
        selectById(id).pipe(Effect.map((found) => found.pipe(Option.map(({ user }) => user)))),
        Option.none(),
      ),
    ),
    findByEmail: Effect.fn("userQueries.findByEmail")((email: Email) =>
      selectByEmail(email).pipe(Effect.orDie),
    ),
    findAll: Effect.fn("userQueries.findAll")((query: UserListQuery) =>
      selectPage(query).pipe(Effect.orDie),
    ),
  };
});
