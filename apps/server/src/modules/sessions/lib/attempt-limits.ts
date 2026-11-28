import { TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import type { Email, UserId } from "@quack/contracts/identity/user";
import { Clock, Duration, Effect } from "effect";

import { ServerConfig } from "#/config.ts";

export type ClientIp = string;

export type AttemptLimit =
  | "signInFailuresPerEmail"
  | "signInFailuresPerIp"
  | "signUpsPerIp"
  | "passwordResetsPerEmail"
  | "passwordResetsPerIp"
  | "emailChangesPerUser"
  | "clientDocumentFetchesPerUser"
  | "tokenFailuresPerIp";

export class AttemptCounter {
  readonly limit: AttemptLimit;
  readonly subject: string;

  private constructor(limit: AttemptLimit, subject: string) {
    this.limit = limit;
    this.subject = subject;
  }

  static signInFailuresOfEmail(email: Email) {
    return new AttemptCounter("signInFailuresPerEmail", email);
  }

  static signInFailuresOfIp(ip: ClientIp) {
    return new AttemptCounter("signInFailuresPerIp", ip);
  }

  static signUpsOfIp(ip: ClientIp) {
    return new AttemptCounter("signUpsPerIp", ip);
  }

  static passwordResetsOfEmail(email: Email) {
    return new AttemptCounter("passwordResetsPerEmail", email);
  }

  static passwordResetsOfIp(ip: ClientIp) {
    return new AttemptCounter("passwordResetsPerIp", ip);
  }

  static emailChangesOfUser(userId: UserId) {
    return new AttemptCounter("emailChangesPerUser", userId);
  }

  static clientDocumentFetchesOfUser(userId: UserId) {
    return new AttemptCounter("clientDocumentFetchesPerUser", userId);
  }

  static tokenFailuresOfIp(ip: ClientIp) {
    return new AttemptCounter("tokenFailuresPerIp", ip);
  }
}

interface AttemptWindow {
  readonly count: number;
  readonly endsAtMillis: number;
}

const sweepEveryMillis = Duration.toMillis(Duration.minutes(1));

/**
 * The attempt limits of `ServerConfig.attemptLimits`, counted in memory, apart for each service that builds it.
 * Not Effect's `RateLimiter`: neither it nor its `RateLimiterStore` can set a counter back to zero.
 * Each operation reads and writes the map in one synchronous step, so two requests never interleave inside one.
 */
export const makeAttemptLimiter = Effect.gen(function* () {
  const attemptLimits = yield* ServerConfig.attemptLimits;
  const windows = new Map<string, AttemptWindow>();
  let sweptAt = yield* Clock.currentTimeMillis;

  const slotOf = (counter: AttemptCounter) => ({
    key: `${counter.limit}:${counter.subject}`,
    ...attemptLimits[counter.limit],
  });

  const openWindow = (key: string, now: number): AttemptWindow | undefined => {
    const window = windows.get(key);

    return window !== undefined && window.endsAtMillis > now ? window : undefined;
  };

  // Without it, a counter nobody reads again would stay for good.
  const sweep = (now: number) => {
    if (now - sweptAt < sweepEveryMillis) return;
    sweptAt = now;

    for (const [key, window] of windows) {
      if (window.endsAtMillis <= now) windows.delete(key);
    }
  };

  return {
    /** Atomic: when one counter is at its limit, it fails and counts on none, so concurrent attempts cannot overshoot. */
    take: Effect.fn("AttemptLimiter.take")(function* (counters: ReadonlyArray<AttemptCounter>) {
      const now = yield* Clock.currentTimeMillis;
      sweep(now);

      const slots = counters.map((counter) => {
        const slot = slotOf(counter);

        return { ...slot, open: openWindow(slot.key, now) };
      });

      const waitMillis = Math.max(
        0,
        ...slots.map(({ open, limit }) =>
          open !== undefined && open.count >= limit ? open.endsAtMillis - now : 0,
        ),
      );

      if (waitMillis > 0) {
        // Rounded up: an attempt made `retryAfter` seconds later finds the window ended.
        return yield* new TooManyAttempts({ retryAfter: Math.ceil(waitMillis / 1000) });
      }

      for (const { key, open, window } of slots) {
        windows.set(key, {
          count: (open?.count ?? 0) + 1,
          endsAtMillis: open?.endsAtMillis ?? now + Duration.toMillis(window),
        });
      }
    }),
    giveBack: Effect.fn("AttemptLimiter.giveBack")(function* (counter: AttemptCounter) {
      const now = yield* Clock.currentTimeMillis;
      const { key } = slotOf(counter);
      const open = openWindow(key, now);

      if (open === undefined || open.count <= 1) {
        windows.delete(key);
      } else {
        windows.set(key, { ...open, count: open.count - 1 });
      }
    }),
    reset: Effect.fn("AttemptLimiter.reset")(function* (counter: AttemptCounter) {
      yield* Effect.sync(() => windows.delete(slotOf(counter).key));
    }),
  };
});
