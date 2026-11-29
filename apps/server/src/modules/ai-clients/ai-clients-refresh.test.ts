import { assert, it } from "@effect/vitest";
import { DateTime, Effect } from "effect";
import { TestClock } from "effect/testing";
import { setGrantsExpiry, setStatus } from "#/modules/testing/index.ts";
import {
  requestOf,
  Browser,
  grantListed,
  withApi,
  token,
  tokenRefusal,
  approvedCode,
  permissionsOf,
  opens,
  tokensOfANewAiClient,
  refreshing,
  answerOf,
} from "#/modules/ai-clients/ai-clients-fixtures.ts";

it.effect("trades a refresh token for new tokens of the same Grant, as the code gave them", () =>
  Effect.gen(function* tradesRefreshTokenNew() {
    const tokens = yield* tokensOfANewAiClient("todos:list");

    const refreshed = yield* token(refreshing(tokens));

    assert.deepStrictEqual(
      { ...refreshed, access_token: undefined, refresh_token: undefined },
      {
        access_token: undefined,
        expires_in: 3600,
        refresh_token: undefined,
        scope: "todos:list",
        token_type: "Bearer",
      },
    );
    assert.notStrictEqual(refreshed.access_token, tokens.access_token);
    assert.notStrictEqual(refreshed.refresh_token, tokens.refresh_token);
    assert.deepStrictEqual(yield* permissionsOf(refreshed.access_token), ["todos:list"]);
  }).pipe(withApi()),
);

it.effect("the resource may be left out of a refresh: the token keeps its own", () =>
  Effect.gen(function* resourceMayLeftOut() {
    const tokens = yield* tokensOfANewAiClient();

    const refreshed = yield* token(refreshing(tokens, { resource: undefined }));

    assert.isTrue(yield* opens(refreshed.access_token));
  }).pipe(withApi()),
);

it.effect(
  "a refresh token given before the User approves the AI Client again refreshes nothing",
  () =>
    Effect.gen(function* refreshTokenGivenBefore() {
      const tokens = yield* tokensOfANewAiClient("todos:list todos:delete");
      yield* approvedCode(requestOf(tokens.clientId, { scope: "todos:list" }));

      assert.strictEqual(yield* tokenRefusal(refreshing(tokens)), "invalid_grant");
    }).pipe(withApi()),
);

it.effect("each refresh token is replaced on use: the new one refreshes in turn", () =>
  Effect.gen(function* eachRefreshTokenReplaced() {
    const tokens = yield* tokensOfANewAiClient();
    const second = yield* token(refreshing(tokens));

    const third = yield* token(refreshing({ ...tokens, ...second }));

    assert.isTrue(yield* opens(third.access_token));
  }).pipe(withApi()),
);

it.effect("a refresh token presented again revokes the whole Grant", () =>
  Effect.gen(function* refreshTokenPresentedAgain() {
    const tokens = yield* tokensOfANewAiClient();
    const refreshed = yield* token(refreshing(tokens));

    assert.strictEqual(yield* tokenRefusal(refreshing(tokens)), "invalid_grant");

    assert.isFalse(yield* opens(refreshed.access_token));
    assert.isFalse(yield* opens(tokens.access_token));
    assert.strictEqual(
      yield* tokenRefusal(refreshing({ ...tokens, ...refreshed })),
      "invalid_grant",
    );
    assert.isUndefined(yield* grantListed(tokens.clientId));
  }).pipe(withApi()),
);

it.effect(
  "of two refreshes of one refresh token at once, one gets tokens, and the Grant is revoked",
  () =>
    Effect.gen(function* twoRefreshesOneRefresh() {
      const tokens = yield* tokensOfANewAiClient();

      const answers = yield* Effect.all(
        [answerOf(refreshing(tokens)), answerOf(refreshing(tokens))],
        { concurrency: "unbounded" },
      );

      assert.deepStrictEqual(answers.toSorted(), ["ok", "refused"]);
      assert.isUndefined(yield* grantListed(tokens.clientId));
    }).pipe(withApi()),
);

it.effect("a Grant lasts 30 days from its last refresh, with no other limit", () =>
  Effect.gen(function* grantLasts30Days() {
    const { clientId, ...first } = yield* tokensOfANewAiClient();
    let { refresh_token } = first;

    for (const _refresh of Array.from({ length: 3 })) {
      yield* TestClock.adjust("29 days");
      ({ refresh_token } = yield* token(refreshing({ clientId, refresh_token })));
    }

    yield* TestClock.adjust("30 days");

    assert.strictEqual(
      yield* tokenRefusal(refreshing({ clientId, refresh_token })),
      "invalid_grant",
    );
  }).pipe(withApi()),
);

it.effect("the access token of an expired Grant opens nothing", () =>
  Effect.gen(function* accessTokenExpiredGrant() {
    const tokens = yield* tokensOfANewAiClient();
    const { user } = yield* Browser;

    // A Grant whose 30 days end within the hour of its token, which no endpoint makes: a defense in depth.
    yield* setGrantsExpiry(user.id, DateTime.add(yield* DateTime.now, { minutes: 10 }));

    yield* TestClock.adjust("10 minutes");

    assert.isFalse(yield* opens(tokens.access_token));
  }).pipe(withApi()),
);

it.effect.each([
  ["no refresh token", { refresh_token: undefined }, "invalid_request"],
  ["a refresh token Quack never gave", { refresh_token: "not-a-token-of-quack" }, "invalid_grant"],
  ["another AI Client", { client_id: "https://evil.example.com/client.json" }, "invalid_grant"],
  ["no AI Client", { client_id: undefined }, "invalid_grant"],
  ["another resource", { resource: "https://other.test/api/mcp" }, "invalid_target"],
] as const)(
  "refuses a refresh with %s, and leaves the refresh token as it was",
  ([_label, change, error]) =>
    Effect.gen(function* refusesRefreshLeavesRefresh() {
      const tokens = yield* tokensOfANewAiClient();

      assert.strictEqual(yield* tokenRefusal(refreshing(tokens, change)), error);

      const refreshedAgain = yield* token(refreshing(tokens));

      assert.isTrue(yield* opens(refreshedAgain.access_token));
    }).pipe(withApi()),
);

it.effect("a User no longer active loses their Grant at their AI Client's next call", () =>
  Effect.gen(function* userNoLongerActive() {
    const tokens = yield* tokensOfANewAiClient();
    const { user } = yield* Browser;
    assert.isTrue(yield* opens(tokens.access_token));

    yield* setStatus(user.id, "suspended");

    assert.isFalse(yield* opens(tokens.access_token));

    // Active again, they find it revoked, not refused for a while.
    yield* setStatus(user.id, "active");

    assert.isFalse(yield* opens(tokens.access_token));
    assert.strictEqual(yield* tokenRefusal(refreshing(tokens)), "invalid_grant");
  }).pipe(withApi()),
);
