import { assert, it } from "@effect/vitest";
import { Forbidden, Unauthenticated } from "@quack/contracts/identity/identity-errors";
import { User, UserId } from "@quack/contracts/identity/user";
import type { Role } from "@quack/contracts/identity/user";
import {
  CannotChangeOwnAccess,
  CannotDeleteSelf,
  UserInvited,
  UserNotFound,
} from "@quack/contracts/users/user-errors";
import { Effect, Struct } from "effect";
import { SecureRandom } from "effect/crypto";
import { aUser, signedIn } from "#/modules/testing/index.ts";
import {
  UsersApi,
  fiveUsers,
  firstPage,
  aSignedInUser,
  visitor,
} from "#/modules/users/users-fixtures.ts";

const anAdmin = Effect.flatMap(aUser({ role: "admin" }), (admin) =>
  Effect.map(signedIn(admin, ["users"]), (client) => ({ admin, client })),
);

it.effect("gives an admin a User by their id, with their Profile", () =>
  Effect.gen(function* givesAdminUserTheir() {
    const { client, ada } = yield* fiveUsers;

    assert.deepStrictEqual(yield* client.users.get({ params: { id: ada.id } }), ada);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("answers UserNotFound, 404, for an id no User has", () =>
  Effect.gen(function* answersUserNotFound404Id() {
    const { client } = yield* anAdmin;
    const id = UserId.make(SecureRandom.uuidV4Unsafe());

    const error = yield* client.users.get({ params: { id } }).pipe(Effect.flip);
    const response = yield* client.users.get({ params: { id }, responseMode: "response-only" });

    assert.deepStrictEqual(error, UserNotFound.make({ id }));
    assert.strictEqual(response.status, 404);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("answers UserNotFound for an id that is no uuid", () =>
  Effect.gen(function* answersUserNotFoundIdNo() {
    const { client } = yield* anAdmin;
    const id = UserId.make("not-a-uuid");

    const error = yield* client.users.get({ params: { id } }).pipe(Effect.flip);

    assert.deepStrictEqual(error, UserNotFound.make({ id }));
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("refuses a user every Users endpoint with Forbidden, 403, and its Permission", () =>
  Effect.gen(function* refusesUserEveryUsers() {
    const { client } = yield* aSignedInUser;
    const target = yield* aUser();
    const params = { id: target.id };

    const errors = [
      yield* client.users.list({ query: firstPage }).pipe(Effect.flip),
      yield* client.users.get({ params }).pipe(Effect.flip),
      yield* client.users.update({ params, payload: { status: "suspended" } }).pipe(Effect.flip),
      yield* client.users.remove({ params }).pipe(Effect.flip),
    ];

    const response = yield* client.users.get({ params, responseMode: "response-only" });

    assert.deepStrictEqual(errors, [
      Forbidden.make({ permission: "users:list" }),
      Forbidden.make({ permission: "users:read" }),
      Forbidden.make({ permission: "users:write" }),
      Forbidden.make({ permission: "users:delete" }),
    ]);
    assert.strictEqual(response.status, 403);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("refuses a visitor with Unauthenticated, 401", () =>
  Effect.gen(function* refusesVisitorUnauthenticated401() {
    const client = yield* visitor;

    const error = yield* client.users.list({ query: firstPage }).pipe(Effect.flip);

    const response = yield* client.users.list({
      query: firstPage,
      responseMode: "response-only",
    });

    assert.deepStrictEqual(error, Unauthenticated.make({}));
    assert.strictEqual(response.status, 401);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect.each([
  ["active", "suspended"],
  ["suspended", "active"],
  ["active", "active"],
  ["suspended", "suspended"],
] as const)("moves a User from %s to %s", ([from, to]) =>
  Effect.gen(function* moveUserBetweenStatuses() {
    const { client } = yield* anAdmin;
    const target = yield* aUser({ status: from });
    const params = { id: target.id };

    const updated = yield* client.users.update({ params, payload: { status: to } });

    assert.deepStrictEqual(updated, User.make(Struct.assign(target, { status: to })));
    assert.deepStrictEqual(yield* client.users.get({ params }), updated);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("changes the Role of a User, and nothing else", () =>
  Effect.gen(function* changesRoleUserNothing() {
    const { client } = yield* anAdmin;
    const target = yield* aUser();
    const role: Role = "admin";

    const user = yield* client.users.update({
      params: { id: target.id },
      payload: { role },
    });

    assert.deepStrictEqual(user, User.make(Struct.assign(target, { role })));
  }).pipe(Effect.provide(UsersApi)),
);

it.effect.each(["active", "suspended"] as const)(
  "refuses to set %s on an invited User, 409, and changes nothing",
  (status) =>
    Effect.gen(function* refusesSetInvitedUser() {
      const { client } = yield* anAdmin;
      const target = yield* aUser({ status: "invited" });
      const params = { id: target.id };

      const error = yield* client.users
        .update({ params, payload: { role: "admin", status } })
        .pipe(Effect.flip);

      const response = yield* client.users.update({
        params,
        payload: { status },
        responseMode: "response-only",
      });

      assert.deepStrictEqual(error, UserInvited.make({ id: target.id }));
      assert.strictEqual(response.status, 409);
      assert.deepStrictEqual(yield* client.users.get({ params }), target);
    }).pipe(Effect.provide(UsersApi)),
);

it.effect("changes the Role of an invited User", () =>
  Effect.gen(function* changesRoleInvitedUser() {
    const { client } = yield* anAdmin;
    const target = yield* aUser({ status: "invited" });

    const user = yield* client.users.update({
      params: { id: target.id },
      payload: { role: "admin" },
    });

    assert.strictEqual(user.role, "admin");
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("refuses an admin a change of their own access, 403", () =>
  Effect.gen(function* refusesAdminChangeTheir() {
    const { admin, client } = yield* anAdmin;
    const params = { id: admin.id };

    const error = yield* client.users
      .update({ params, payload: { status: "suspended" } })
      .pipe(Effect.flip);

    const response = yield* client.users.update({
      params,
      payload: { role: "user" },
      responseMode: "response-only",
    });

    const stored = yield* client.users.get({ params });

    assert.deepStrictEqual(error, CannotChangeOwnAccess.make({}));
    assert.strictEqual(response.status, 403);
    assert.deepStrictEqual([stored.role, stored.status], ["admin", "active"]);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("answers UserNotFound, 404, for a change to an id no User has", () =>
  Effect.gen(function* answersUserNotFound404Change() {
    const { client } = yield* anAdmin;
    const id = UserId.make(SecureRandom.uuidV4Unsafe());

    const error = yield* client.users
      .update({ params: { id }, payload: { role: "admin" } })
      .pipe(Effect.flip);

    assert.deepStrictEqual(error, UserNotFound.make({ id }));
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("deletes a User, who is then found no more", () =>
  Effect.gen(function* deletesUserWhoThen() {
    const { client } = yield* anAdmin;
    const target = yield* aUser();
    const params = { id: target.id };

    const response = yield* client.users.remove({ params, responseMode: "response-only" });
    const error = yield* client.users.get({ params }).pipe(Effect.flip);

    assert.strictEqual(response.status, 204);
    assert.deepStrictEqual(error, UserNotFound.make({ id: target.id }));
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("refuses an admin to delete themself, 403, and deletes nothing", () =>
  Effect.gen(function* refusesAdminDeleteThemself() {
    const { admin, client } = yield* anAdmin;
    const params = { id: admin.id };

    const error = yield* client.users.remove({ params }).pipe(Effect.flip);
    const response = yield* client.users.remove({ params, responseMode: "response-only" });

    assert.deepStrictEqual(error, CannotDeleteSelf.make({}));
    assert.strictEqual(response.status, 403);
    assert.strictEqual((yield* client.users.get({ params })).id, admin.id);
  }).pipe(Effect.provide(UsersApi)),
);

it.effect("answers UserNotFound, 404, to delete an id no User has", () =>
  Effect.gen(function* answersUserNotFound404Delete() {
    const { client } = yield* anAdmin;
    const id = UserId.make(SecureRandom.uuidV4Unsafe());

    const error = yield* client.users.remove({ params: { id } }).pipe(Effect.flip);

    assert.deepStrictEqual(error, UserNotFound.make({ id }));
  }).pipe(Effect.provide(UsersApi)),
);
