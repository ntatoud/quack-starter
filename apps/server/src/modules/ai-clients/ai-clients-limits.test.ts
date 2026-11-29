import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import {
  fetchesOf,
  anAiClient,
  requestOf,
  aSignedInUser,
  as,
  check,
  withLimits,
  token,
  tokenRefusal,
  opens,
  tokensOfANewAiClient,
  refreshing,
} from "#/modules/ai-clients/ai-clients-fixtures.ts";

it.effect(
  "refuses a check after 30 fetches of a document for one User in 15 minutes: TooManyAttempts",
  () =>
    Effect.gen(function* refusesCheckAfter30() {
      const cached = anAiClient({}, { "cache-control": "max-age=3600" });
      yield* check(requestOf(cached));

      for (const _fetch of Array.from({ length: 29 })) {
        yield* TestClock.adjust("10 seconds");
        yield* check(requestOf(anAiClient()));
      }

      const fresh = anAiClient();
      const refused = yield* check(requestOf(fresh)).pipe(Effect.flip);
      const fromCache = yield* check(requestOf(cached));

      const forAnother = yield* check(requestOf(fresh)).pipe(as(yield* aSignedInUser));

      assert.include(refused, { _tag: "TooManyAttempts", retryAfter: 900 - 290 });
      assert.strictEqual(fromCache.aiClient.id, cached);
      assert.strictEqual(forAnother.aiClient.id, fresh);
      assert.strictEqual(fetchesOf(fresh), 1);
    }).pipe(withLimits()),
);

it.effect(
  "refuses a token request after 20 failed exchanges in 15 minutes, and counts no success",
  () =>
    Effect.gen(function* refusesTokenRequestAfter() {
      const tokens = yield* tokensOfANewAiClient();

      for (const _refresh of Array.from({ length: 25 })) {
        Object.assign(tokens, yield* token(refreshing(tokens)));
      }

      const failures = yield* Effect.forEach(Array.from({ length: 20 }), () =>
        tokenRefusal(refreshing(tokens, { refresh_token: "not-a-token-of-quack" })),
      );

      yield* TestClock.adjust("5 minutes");
      const refused = yield* token(refreshing(tokens)).pipe(Effect.flip);
      yield* TestClock.adjust("10 minutes");
      const afterTheWindow = yield* token(refreshing(tokens));

      assert.deepStrictEqual(
        failures,
        Array.from({ length: 20 }, () => "invalid_grant"),
      );
      assert.include(refused, { _tag: "TooManyAttempts", retryAfter: 600 });
      assert.isTrue(yield* opens(afterTheWindow.access_token));
    }).pipe(withLimits()),
);

it.effect("takes the limits of the OAuth routes and their windows from the config", () =>
  Effect.gen(function* takesLimitsOAuthRoutes() {
    const fetchedOnce = anAiClient();
    yield* check(requestOf(fetchedOnce));
    const refusedCheck = yield* check(requestOf(anAiClient())).pipe(Effect.flip);
    yield* tokenRefusal(refreshing({ clientId: fetchedOnce, refresh_token: "unknown" }));

    const refusedToken = yield* token(
      refreshing({ clientId: fetchedOnce, refresh_token: "unknown" }),
    ).pipe(Effect.flip);

    assert.include(refusedCheck, { _tag: "TooManyAttempts", retryAfter: 60 });
    assert.include(refusedToken, { _tag: "TooManyAttempts", retryAfter: 30 });
  }).pipe(
    withLimits({
      CLIENT_DOCUMENT_FETCHES_PER_USER: "1",
      CLIENT_DOCUMENT_FETCHES_PER_USER_WINDOW: "1 minute",
      TOKEN_FAILURES_PER_IP: "1",
      TOKEN_FAILURES_PER_IP_WINDOW: "30 seconds",
    }),
  ),
);
