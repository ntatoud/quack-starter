import { AiClientId, GrantId } from "@quack/contracts/grants/grant";
import { UserId } from "@quack/contracts/identity/user";
import { Permission } from "@quack/contracts/permission";
import { executor } from "@quack/effect-kysely/kysely";
import { Effect, Option, Schema, Struct } from "effect";
import type { DateTime } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";

import { db, isStorableId } from "#/database/db.ts";
import type { AccessToken, GrantDraft, RefreshToken } from "#/modules/ai-clients/lib/grant.ts";

const GrantRow = Schema.Struct({
  aiClientId: AiClientId,
  aiClientName: Schema.String,
  expiresAt: Schema.DateTimeUtcFromDate,
  id: GrantId,
  lastUsedAt: Schema.NullOr(Schema.DateTimeUtcFromDate),
  permissions: Schema.Array(Permission),
  redirectUri: Schema.String,
  resource: Schema.String,
  userId: UserId,
});

const GrantDraftRow = GrantRow.mapFields(Struct.omit(["id", "lastUsedAt"]));

const AccessTokenRow = Schema.Struct({
  expiresAt: Schema.DateTimeUtcFromDate,
  grantId: GrantId,
  permissions: Schema.Array(Permission),
  resource: Schema.String,
  tokenHash: Schema.String,
});

const RefreshTokenRow = Schema.Struct({
  grantId: GrantId,
  permissions: Schema.Array(Permission),
  replaced: Schema.Boolean,
  resource: Schema.String,
  tokenHash: Schema.String,
});

// One row of the join: the Grant's columns, and its token's under an `access_token_` prefix.
const GrantWithAccessTokenRow = Schema.Struct({
  ...GrantRow.fields,
  accessTokenExpiresAt: Schema.DateTimeUtcFromDate,
  accessTokenHash: Schema.String,
  accessTokenPermissions: Schema.Array(Permission),
  accessTokenResource: Schema.String,
});

const GrantWithRefreshTokenRow = Schema.Struct({
  ...GrantRow.fields,
  refreshTokenHash: Schema.String,
  refreshTokenPermissions: Schema.Array(Permission),
  refreshTokenReplaced: Schema.Boolean,
  refreshTokenResource: Schema.String,
});

/** The queries of the Grants and of their tokens, which `Grants` and `AuthorizationRequests` run. */
export const grantQueries = Effect.gen(function* grantQueries() {
  const sql = yield* SqlClient.SqlClient;
  const execute = yield* executor;

  const grantColumns = [
    "id",
    "userId",
    "aiClientId",
    "aiClientName",
    "redirectUri",
    "resource",
    "permissions",
    "expiresAt",
    "lastUsedAt",
  ] as const;

  const upsert = SqlSchema.findOne({
    Request: GrantDraftRow,
    Result: GrantRow,
    // One statement, so no token outlives the terms it was given under.
    execute: (draft) =>
      execute(
        db
          .with("saved", (query) =>
            query
              .insertInto("grants")
              .values(draft)
              .onConflict((conflict) =>
                conflict.constraint("grants_user_id_ai_client_id_key").doUpdateSet((eb) => ({
                  aiClientName: eb.ref("excluded.aiClientName"),
                  expiresAt: eb.ref("excluded.expiresAt"),
                  permissions: eb.ref("excluded.permissions"),
                  redirectUri: eb.ref("excluded.redirectUri"),
                  resource: eb.ref("excluded.resource"),
                })),
              )
              .returning(grantColumns),
          )
          .with("revoked_access", (query) =>
            query
              .deleteFrom("grantAccessTokens")
              .where("grantId", "in", (eb) => eb.selectFrom("saved").select("id")),
          )
          .with("revoked_refresh", (query) =>
            query
              .deleteFrom("grantRefreshTokens")
              .where("grantId", "in", (eb) => eb.selectFrom("saved").select("id")),
          )
          .selectFrom("saved")
          .select(grantColumns),
      ),
  });

  const findOf = SqlSchema.findOneOption({
    Request: GrantDraftRow.mapFields(Struct.pick(["userId", "aiClientId"])),
    Result: GrantRow,
    execute: ({ userId, aiClientId }) =>
      execute(
        db
          .selectFrom("grants")
          .select(grantColumns)
          .where("userId", "=", userId)
          .where("aiClientId", "=", aiClientId),
      ),
  });

  const listOf = SqlSchema.findAll({
    Request: UserId,
    Result: GrantRow,
    execute: (userId) =>
      execute(
        db
          .selectFrom("grants")
          .select(grantColumns)
          .where("userId", "=", userId)
          .orderBy("lastUsedAt", (order) => order.desc().nullsLast())
          .orderBy("id"),
      ),
  });

  const markUsed = SqlSchema.void({
    Request: GrantRow.mapFields(Struct.pick(["id", "lastUsedAt"])),
    execute: ({ id, lastUsedAt }) =>
      execute(db.updateTable("grants").set({ lastUsedAt }).where("id", "=", id)),
  });

  const insertAccessToken = SqlSchema.void({
    Request: AccessTokenRow,
    execute: (token) => execute(db.insertInto("grantAccessTokens").values(token)),
  });

  const findByAccessToken = SqlSchema.findOneOption({
    Request: Schema.String,
    Result: GrantWithAccessTokenRow,
    execute: (tokenHash) =>
      execute(
        db
          .selectFrom("grantAccessTokens as token")
          .innerJoin("grants", "grants.id", "token.grantId")
          .selectAll("grants")
          .select([
            "token.tokenHash as accessTokenHash",
            "token.resource as accessTokenResource",
            "token.permissions as accessTokenPermissions",
            "token.expiresAt as accessTokenExpiresAt",
          ])
          .where("token.tokenHash", "=", tokenHash),
      ),
  });

  const insertRefreshToken = SqlSchema.void({
    Request: RefreshTokenRow,
    execute: (token) => execute(db.insertInto("grantRefreshTokens").values(token)),
  });

  const findByRefreshToken = SqlSchema.findOneOption({
    Request: Schema.String,
    Result: GrantWithRefreshTokenRow,
    execute: (tokenHash) =>
      execute(
        db
          .selectFrom("grantRefreshTokens as token")
          .innerJoin("grants", "grants.id", "token.grantId")
          .selectAll("grants")
          .select([
            "token.tokenHash as refreshTokenHash",
            "token.resource as refreshTokenResource",
            "token.permissions as refreshTokenPermissions",
            "token.replaced as refreshTokenReplaced",
          ])
          .where("token.tokenHash", "=", tokenHash),
      ),
  });

  // Locks the Grant before the token: a revocation, which deletes the Grant first, then waits for the
  // rotation to end instead of deadlocking with it.
  const lockGrant = SqlSchema.findAll({
    Request: Schema.String,
    Result: Schema.Struct({ id: GrantId }),
    execute: (id) =>
      execute(db.selectFrom("grants").select("id").where("id", "=", id).forNoKeyUpdate()),
  });

  const markReplaced = SqlSchema.findAll({
    Request: RefreshTokenRow.mapFields(Struct.pick(["tokenHash", "grantId"])),
    Result: Schema.Struct({ tokenHash: Schema.String }),
    execute: ({ tokenHash, grantId }) =>
      execute(
        db
          .updateTable("grantRefreshTokens")
          .set({ replaced: true })
          .where("tokenHash", "=", tokenHash)
          .where("grantId", "=", grantId)
          .where("replaced", "=", false)
          .returning("tokenHash"),
      ),
  });

  const extend = SqlSchema.void({
    Request: GrantRow.mapFields(Struct.pick(["id", "expiresAt"])),
    execute: ({ id, expiresAt }) =>
      execute(db.updateTable("grants").set({ expiresAt }).where("id", "=", id)),
  });

  const changePermissionsOf = SqlSchema.findOneOption({
    Request: GrantRow.mapFields(Struct.pick(["id", "userId", "permissions"])),
    Result: GrantRow,
    // One statement, so no token keeps the Permissions the Grant had.
    execute: ({ id, userId, permissions }) =>
      execute(
        db
          .with("changed", (query) =>
            query
              .updateTable("grants")
              .set({ permissions })
              .where("id", "=", id)
              .where("userId", "=", userId)
              .returning(grantColumns),
          )
          .with("access", (query) =>
            query
              .updateTable("grantAccessTokens")
              .set({ permissions })
              .where("grantId", "in", (eb) => eb.selectFrom("changed").select("id")),
          )
          .with("refresh", (query) =>
            query
              .updateTable("grantRefreshTokens")
              .set({ permissions })
              .where("grantId", "in", (eb) => eb.selectFrom("changed").select("id")),
          )
          .selectFrom("changed")
          .select(grantColumns),
      ),
  });

  const revoke = SqlSchema.void({
    Request: Schema.String,
    execute: (id) => execute(db.deleteFrom("grants").where("id", "=", id)),
  });

  const revokeOf = SqlSchema.findAll({
    Request: GrantRow.mapFields(Struct.pick(["id", "userId"])),
    Result: Schema.Struct({ id: GrantId }),
    execute: ({ id, userId }) =>
      execute(
        db.deleteFrom("grants").where("id", "=", id).where("userId", "=", userId).returning("id"),
      ),
  });

  return {
    /**
     * At once: sets the Permissions of the Grant, and of its access and refresh tokens, to `permissions`, as the User
     * approves them in their settings. None when the User gave no Grant of this id.
     */
    changePermissionsOf: Effect.fn("grantQueries.changePermissionsOf")(
      (userId: UserId, id: GrantId, permissions: readonly Permission[]) => {
        if (!isStorableId(userId) || !isStorableId(id)) return Effect.succeedNone;

        return changePermissionsOf({ id, permissions, userId }).pipe(Effect.orDie);
      },
    ),
    /** Gives back an expired token or Grant as well: their reader judges expiry. */
    findByAccessToken: Effect.fn("grantQueries.findByAccessToken")((tokenHash: string) =>
      findByAccessToken(tokenHash).pipe(
        Effect.map(
          Option.map(
            ({
              accessTokenHash,
              accessTokenResource,
              accessTokenPermissions,
              accessTokenExpiresAt,
              ...grant
            }) => ({
              accessToken: {
                expiresAt: accessTokenExpiresAt,
                grantId: grant.id,
                permissions: accessTokenPermissions,
                resource: accessTokenResource,
                tokenHash: accessTokenHash,
              },
              grant,
            }),
          ),
        ),
        Effect.orDie,
      ),
    ),
    /** Gives back a replaced token as well: its reader judges reuse. */
    findByRefreshToken: Effect.fn("grantQueries.findByRefreshToken")((tokenHash: string) =>
      findByRefreshToken(tokenHash).pipe(
        Effect.map(
          Option.map(
            ({
              refreshTokenHash,
              refreshTokenResource,
              refreshTokenPermissions,
              refreshTokenReplaced,
              ...grant
            }) => ({
              grant,
              refreshToken: {
                grantId: grant.id,
                permissions: refreshTokenPermissions,
                replaced: refreshTokenReplaced,
                resource: refreshTokenResource,
                tokenHash: refreshTokenHash,
              },
            }),
          ),
        ),
        Effect.orDie,
      ),
    ),
    findOf: Effect.fn("grantQueries.findOf")((userId: UserId, aiClientId: AiClientId) => {
      if (!isStorableId(userId)) return Effect.succeedNone;

      return findOf({ aiClientId, userId }).pipe(Effect.orDie);
    }),
    /** Expired ones too, last used first, then those never used. */
    listOf: Effect.fn("grantQueries.listOf")((userId: UserId) => {
      if (!isStorableId(userId)) return Effect.succeed([]);

      return listOf(userId).pipe(Effect.orDie);
    }),
    markUsed: Effect.fn("grantQueries.markUsed")((id: GrantId, lastUsedAt: DateTime.Utc) =>
      markUsed({ id, lastUsedAt }).pipe(Effect.orDie),
    ),
    revoke: Effect.fn("grantQueries.revoke")((id: GrantId) => revoke(id).pipe(Effect.orDie)),
    /** False when the User gave no Grant of this id. */
    revokeOf: Effect.fn("grantQueries.revokeOf")((userId: UserId, id: GrantId) => {
      if (!isStorableId(userId) || !isStorableId(id)) return Effect.succeed(false);

      return revokeOf({ id, userId }).pipe(
        Effect.map((revoked: readonly unknown[]) => revoked.length > 0),
        Effect.orDie,
      );
    }),
    /**
     * At once: replaces the token, unless it was already, with the tokens of `next`, and extends its
     * Grant. False when the token was replaced or its Grant revoked first: of two callers that rotate the
     * same token at once, one gets false.
     */
    rotateRefreshToken: Effect.fn("grantQueries.rotateRefreshToken")(
      (
        tokenHash: string,
        {
          accessToken,
          refreshToken,
          grantExpiresAt,
        }: {
          readonly accessToken: AccessToken;
          readonly refreshToken: RefreshToken;
          readonly grantExpiresAt: DateTime.Utc;
        },
      ) => {
        const { grantId } = refreshToken;

        return Effect.gen(function* rotateRefreshToken() {
          if ((yield* lockGrant(grantId)).length === 0) return false;

          if ((yield* markReplaced({ grantId, tokenHash })).length === 0) return false;

          yield* insertAccessToken(accessToken);
          yield* insertRefreshToken(refreshToken);
          yield* extend({ expiresAt: grantExpiresAt, id: grantId });

          return true;
        }).pipe(sql.withTransaction, Effect.orDie);
      },
    ),
    /**
     * One Grant per User and AI Client: saving one they already gave replaces its terms, keeps its id, and
     * revokes its access and refresh tokens at once, since a token given before could hold more than the
     * new terms.
     */
    save: Effect.fn("grantQueries.save")((draft: GrantDraft) => upsert(draft).pipe(Effect.orDie)),
    saveAccessToken: Effect.fn("grantQueries.saveAccessToken")((token: AccessToken) =>
      insertAccessToken(token).pipe(Effect.orDie),
    ),
    saveRefreshToken: Effect.fn("grantQueries.saveRefreshToken")((token: RefreshToken) =>
      insertRefreshToken(token).pipe(Effect.orDie),
    ),
  };
});
