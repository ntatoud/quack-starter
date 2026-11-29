import type { UserId } from "@quack/contracts/identity/user";
import { executor } from "@quack/effect-kysely/kysely";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";

import { db } from "#/database/db.ts";

/** The Sessions stored for the User, as the table holds them: no endpoint answers how a Session is stored. */
export const storedSessionsOf = Effect.fn("storedSessionsOf")(function* storedSessionsOf(
  userId: UserId,
) {
  const execute = yield* executor;

  return yield* SqlSchema.findAll({
    Request: Schema.String,
    Result: Schema.Struct({ expiresAt: Schema.DateTimeUtcFromDate, tokenHash: Schema.String }),
    execute: (id) =>
      execute(
        db.selectFrom("sessions").select(["tokenHash", "expiresAt"]).where("userId", "=", id),
      ),
  })(userId).pipe(Effect.orDie);
});
