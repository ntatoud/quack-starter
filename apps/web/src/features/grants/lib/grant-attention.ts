import type { Grant } from "@quack/contracts/grants/grant";
import { DateTime, Duration } from "effect";

import { timeAgo } from "#/lib/time-ago.ts";

/** A Grant lasts 30 days from its last refresh: one with a week left has not been used for three. */
const expiresSoon = Duration.days(7);

function expiryOf(expiresAt: Date, now: Date): string {
  // Past already on a page left open: the server lists no expired Grant.
  if (expiresAt <= now) return "Expired";

  return `Expires ${timeAgo(expiresAt, now)} if unused`;
}

/** Why a Grant needs a look from its User, if it does: an empty list for one that does not. */
export function attentionOf(grant: Grant, now: Date): readonly string[] {
  const expiresAt = DateTime.toDateUtc(grant.expiresAt);
  const attention: string[] = [];

  if (expiresAt.getTime() - now.getTime() <= Duration.toMillis(expiresSoon)) {
    attention.push(expiryOf(expiresAt, now));
  }

  if (grant.loopbackOnly) attention.push("Runs on this machine");

  return attention;
}
