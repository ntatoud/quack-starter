import type { UserId } from "@quack/contracts/identity/user";
import { executor } from "@quack/effect-kysely/kysely";
import { DateTime, Effect } from "effect";

import { db } from "#/database/db.ts";

/**
 * Sets when the User's Grants end, as no endpoint does: approving and refreshing always give a Grant 30 days, which
 * outlive the hour of any access token.
 */
export const setGrantsExpiry = Effect.fn("setGrantsExpiry")(function* setGrantsExpiry(
  userId: UserId,
  expiresAt: DateTime.Utc,
) {
  const execute = yield* executor;

  yield* execute(
    db
      .updateTable("grants")
      .set({ expiresAt: DateTime.toDateUtc(expiresAt) })
      .where("userId", "=", userId),
  ).pipe(Effect.orDie);
});
