import { AiClientId } from "@quack/contracts/grants/grant";
import { UserId } from "@quack/contracts/identity/user";
import { Permission } from "@quack/contracts/permission";
import { executor } from "@quack/effect-kysely/kysely";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";

import { db } from "#/database/db.ts";
import type { AuthorizationCode } from "#/modules/ai-clients/lib/authorization-code.ts";

const AuthorizationCodeRow = Schema.Struct({
  aiClientId: AiClientId,
  aiClientName: Schema.String,
  codeChallenge: Schema.String,
  codeHash: Schema.String,
  expiresAt: Schema.DateTimeUtcFromDate,
  permissions: Schema.Array(Permission),
  redirectUri: Schema.String,
  resource: Schema.String,
  userId: UserId,
});

/** The queries of the authorization codes, which a User's approval saves and the token endpoint takes. */
export const authorizationCodeQueries = Effect.gen(function* authorizationCodeQueries() {
  const execute = yield* executor;

  const insert = SqlSchema.void({
    Request: AuthorizationCodeRow,
    execute: (code) => execute(db.insertInto("authorizationCodes").values(code)),
  });

  // One statement finds and removes the code, so two exchanges of it never both find it.
  const take = SqlSchema.findOneOption({
    Request: Schema.String,
    Result: AuthorizationCodeRow,
    execute: (codeHash) =>
      execute(db.deleteFrom("authorizationCodes").where("codeHash", "=", codeHash).returningAll()),
  });

  return {
    save: Effect.fn("authorizationCodeQueries.save")((code: AuthorizationCode) =>
      insert(code).pipe(Effect.orDie),
    ),
    /**
     * Removes the code as it finds it, so a code is redeemed once, even by two requests at once. Gives back an
     * expired code as well: its redeemer judges expiry.
     */
    take: Effect.fn("authorizationCodeQueries.take")((codeHash: string) =>
      take(codeHash).pipe(Effect.orDie),
    ),
  };
});
