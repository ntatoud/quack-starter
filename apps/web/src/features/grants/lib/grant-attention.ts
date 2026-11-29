import type { Grant } from "@quack/contracts/grants/grant";
import { DateTime, Duration } from "effect";

import { timeAgo } from "#/lib/time-ago.ts";

/** A Grant lasts 30 days from its last refresh: one with a week left has not been used for three. */
const expiresSoon = Duration.days(7);

/** Why a Grant needs a look from its User, if it does: an empty list for one that does not. */
export const attentionOf = (grant: Grant, now: Date): readonly string[] => {
  const expiresAt = DateTime.toDateUtc(grant.expiresAt);
  // Past already on a page left open: the server lists no expired Grant.
  const expiry = expiresAt > now ? `Expires ${timeAgo(expiresAt, now)} if unused` : "Expired";

  return [
    ...(expiresAt.getTime() - now.getTime() <= Duration.toMillis(expiresSoon) ? [expiry] : []),
    ...(grant.loopbackOnly ? ["Runs on this machine"] : []),
  ];
};
