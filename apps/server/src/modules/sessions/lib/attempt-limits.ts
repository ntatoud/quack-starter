import { TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import { Clock, Duration, Effect } from "effect";
import type { Config } from "effect";

import { ServerConfig } from "#/config.ts";

interface AttemptWindow {
  readonly count: number;
  readonly endsAtMillis: number;
}

interface AttemptSlot {
  readonly key: string;
  readonly limit: number;
  readonly window: Duration.Duration;
}

interface OpenSlot extends AttemptSlot {
  readonly open: AttemptWindow | undefined;
}

const sweepEveryMillis = Duration.toMillis(Duration.minutes(1));

export type ClientIp = string;

// Named by its caller, so a module adds a limit to `ServerConfig.attemptLimits` without touching this one.
export interface AttemptCounter {
  readonly limit: keyof Config.Success<typeof ServerConfig.attemptLimits>;
  readonly subject: string;
}

/**
 * The attempt limits of `ServerConfig.attemptLimits`, counted in memory, apart for each service that builds it.
 * Not Effect's `RateLimiter`: neither it nor its `RateLimiterStore` can set a counter back to zero.
 * Each operation reads and writes the map in one synchronous step, so two requests never interleave inside one.
 */
export const makeAttemptLimiter = Effect.gen(function* makeAttemptLimiter() {
  const attemptLimits = yield* ServerConfig.attemptLimits;
  const windows = new Map<string, AttemptWindow>();
  let sweptAt = yield* Clock.currentTimeMillis;

  function slotOf(counter: AttemptCounter): AttemptSlot {
    return {
      key: `${counter.limit}:${counter.subject}`,
      ...attemptLimits[counter.limit],
    };
  }

  function openWindow(key: string, now: number): AttemptWindow | undefined {
    const window = windows.get(key);

    if (window === undefined || window.endsAtMillis <= now) return undefined;

    return window;
  }

  // Without it, a counter nobody reads again would stay for good.
  function sweep(now: number): void {
    if (now - sweptAt < sweepEveryMillis) return;
    sweptAt = now;

    for (const [key, window] of windows) {
      if (window.endsAtMillis <= now) windows.delete(key);
    }
  }

  return {
    giveBack: Effect.fn("AttemptLimiter.giveBack")(function* giveBack(counter: AttemptCounter) {
      const now = yield* Clock.currentTimeMillis;
      const { key } = slotOf(counter);
      const open = openWindow(key, now);

      if (open === undefined || open.count <= 1) {
        windows.delete(key);
      } else {
        windows.set(key, { ...open, count: open.count - 1 });
      }
    }),
    reset: Effect.fn("AttemptLimiter.reset")(function* reset(counter: AttemptCounter) {
      yield* Effect.sync(() => windows.delete(slotOf(counter).key));
    }),
    /** Atomic: when one counter is at its limit, it fails and counts on none, so concurrent attempts cannot overshoot. */
    take: Effect.fn("AttemptLimiter.take")(function* take(counters: readonly AttemptCounter[]) {
      const now = yield* Clock.currentTimeMillis;
      sweep(now);

      const slots: readonly OpenSlot[] = counters.map((counter) => {
        const slot = slotOf(counter);

        return { ...slot, open: openWindow(slot.key, now) };
      });

      const waitMillis = Math.max(
        0,
        ...slots.map(({ open, limit }) => {
          if (open === undefined || open.count < limit) return 0;

          return open.endsAtMillis - now;
        }),
      );

      if (waitMillis > 0) {
        // Rounded up: an attempt made `retryAfter` seconds later finds the window ended.
        return yield* Effect.fail(
          TooManyAttempts.make({ retryAfter: Math.ceil(waitMillis / 1000) }),
        );
      }

      for (const { key, open, window } of slots) {
        windows.set(key, {
          count: (open?.count ?? 0) + 1,
          endsAtMillis: open?.endsAtMillis ?? now + Duration.toMillis(window),
        });
      }

      return yield* Effect.void;
    }),
  };
});
