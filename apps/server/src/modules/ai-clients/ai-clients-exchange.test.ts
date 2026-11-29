import { assert, it } from "@effect/vitest";
import { GrantId } from "@quack/contracts/grants/grant";
import type {
  AuthorizationRedirect,
  AuthorizationRequestParams,
} from "@quack/contracts/oauth/authorization-request";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import {
  publicOrigin,
  anAiClient,
  requestOf,
  client,
  check,
  listGrants,
  grantListed,
  withApi,
  redirectUri,
  approve,
  onTheConsentPage,
  token,
  tokenRefusal,
  codeVerifier,
  approvedCode,
  permissionsOf,
} from "#/modules/ai-clients/ai-clients-fixtures.ts";
import type { DecisionError, Browser } from "#/modules/ai-clients/ai-clients-fixtures.ts";

function deny(
  payload: AuthorizationRequestParams & { readonly csrfToken: string },
): Effect.Effect<typeof AuthorizationRedirect.Type, DecisionError, Browser> {
  return client.pipe(Effect.flatMap((api) => api.oauth.denyAuthorization({ payload })));
}

it.effect("the code redeems once, for what the User approved", () =>
  Effect.gen(function* codeRedeemsOnceWhat() {
    const clientId = anAiClient({ redirect_uris: ["http://localhost/callback"] });

    const exchange = yield* approvedCode(
      requestOf(clientId, {
        redirect_uri: "http://localhost:51234/callback",
        scope: "todos:delete todos:list",
      }),
    );

    assert.strictEqual((yield* token(exchange)).scope, "todos:list todos:delete");
    assert.strictEqual(yield* tokenRefusal(exchange), "invalid_grant");
  }).pipe(withApi()),
);

it.effect("each approval gets a code of its own", () =>
  Effect.gen(function* eachApprovalGetsCode() {
    const decision = yield* onTheConsentPage(requestOf(anAiClient()));

    const codes = new Set<string | null>();

    for (const _round of Array.from({ length: 3 })) {
      codes.add(new URL((yield* approve(decision)).redirectTo).searchParams.get("code"));
    }

    assert.strictEqual(codes.size, 3);
  }).pipe(withApi()),
);

it.effect("leaves out the state when the AI Client sent none", () =>
  Effect.gen(function* leavesOutStateWhen() {
    const decision = yield* onTheConsentPage(requestOf(anAiClient()));

    const approved = new URL((yield* approve(decision)).redirectTo);
    const denied = new URL((yield* deny(decision)).redirectTo);

    assert.isFalse(approved.searchParams.has("state"));
    assert.isFalse(denied.searchParams.has("state"));
  }).pipe(withApi()),
);

it.effect("denying sends the User back to the AI Client with access_denied, and no code", () =>
  Effect.gen(function* denyingSendsUserBack() {
    const decision = yield* onTheConsentPage(requestOf(anAiClient(), { state: "abc" }));

    const url = new URL((yield* deny(decision)).redirectTo);

    assert.strictEqual(`${url.origin}${url.pathname}`, redirectUri);
    assert.strictEqual(url.searchParams.get("error"), "access_denied");
    assert.strictEqual(url.searchParams.get("state"), "abc");
    assert.strictEqual(url.searchParams.get("iss"), publicOrigin);
    assert.isFalse(url.searchParams.has("code"));
  }).pipe(withApi()),
);

it.effect("refuses a decision that does not carry the CSRF token of the consent page", () =>
  Effect.gen(function* refusesDecisionDoesNot() {
    const request = requestOf(anAiClient());
    const { csrfToken } = yield* check(request);

    for (const forged of ["", "forged", `${csrfToken}x`, csrfToken.slice(1)]) {
      const decision = { ...request, csrfToken: forged, permissions: ["todos:list"] as const };
      assert.strictEqual((yield* Effect.flip(approve(decision)))._tag, "InvalidCsrfToken");
      assert.strictEqual((yield* Effect.flip(deny(decision)))._tag, "InvalidCsrfToken");
    }
  }).pipe(withApi()),
);

it.effect(
  "validates the request again, so a decision never sends the User where the AI Client does not list",
  () =>
    Effect.gen(function* validatesRequestAgainSo() {
      const clientId = anAiClient();
      const { csrfToken } = yield* check(requestOf(clientId));

      const tampered = {
        ...requestOf(clientId, { redirect_uri: "https://evil.example.com/callback" }),
        csrfToken,
        permissions: ["todos:list"] as const,
      };

      for (const decide of [approve, deny]) {
        const error = yield* Effect.flip(decide(tampered));
        assert.strictEqual(error._tag, "AuthorizationRequestRefused");
      }
    }).pipe(withApi()),
);

it.effect("approving the same AI Client again updates its one Grant", () =>
  Effect.gen(function* approvingSameAIClient() {
    const clientId = anAiClient();
    yield* approvedCode(requestOf(clientId));
    const first = yield* grantListed(clientId);

    yield* approvedCode(requestOf(clientId, { scope: "todos:delete" }));

    const listed = (yield* listGrants).filter((grant) => grant.aiClient.id === clientId);
    assert.deepStrictEqual(
      listed.map(({ id, permissions }) => ({ id, permissions })),
      [{ id: first?.id ?? GrantId.make(""), permissions: ["todos:delete"] }],
    );
  }).pipe(withApi()),
);

it.effect.each([
  {
    asked: "todos:list todos:write",
    case: "fewer",
    expected: ["todos:write"],
    ticked: ["todos:write"],
  },
  {
    asked: "todos:list",
    case: "more",
    expected: ["todos:list", "todos:delete"],
    ticked: ["todos:delete", "todos:list"],
  },
] as const)(
  "the Grant and its tokens hold what the User ticked, $case than asked, and the scope names it",
  ({ asked, expected, ticked }) =>
    Effect.gen(function* grantTokensHoldWhat() {
      const clientId = anAiClient();
      const exchange = yield* approvedCode(requestOf(clientId, { scope: asked }), ticked);

      const grant = yield* grantListed(clientId);
      const response = yield* token(exchange);

      assert.deepStrictEqual(grant?.permissions, expected);
      assert.strictEqual(response.scope, expected.join(" "));
    }).pipe(withApi()),
);

it.effect("refuses an approval of nothing, or of a Permission no Grant may hold", () =>
  Effect.gen(function* refusesApprovalNothingOr() {
    const clientId = anAiClient();

    for (const ticked of [[], ["users:list"], ["todos:list", "users:list"]] as const) {
      const page = yield* onTheConsentPage(requestOf(clientId), ticked);
      const error = yield* Effect.flip(approve(page));

      assert.include(error, { _tag: "AuthorizationRequestRefused", error: "invalid_scope" });
    }

    assert.isUndefined(yield* grantListed(clientId));
  }).pipe(withApi()),
);

it.effect("the consent page then knows the Permissions of the Grant", () =>
  Effect.gen(function* consentPageThenKnows() {
    const clientId = anAiClient();
    yield* approvedCode(requestOf(clientId));

    const request = yield* check(requestOf(clientId, { scope: "todos:delete" }));

    assert.deepStrictEqual(request.grantedPermissions, ["todos:list", "todos:write"]);
    assert.isFalse(request.consentRemembered);
  }).pipe(withApi()),
);

it.effect("exchanges a code for an access token of the Grant, valid one hour", () =>
  Effect.gen(function* exchangesCodeAccessToken() {
    const exchange = yield* approvedCode(requestOf(anAiClient()));

    const response = yield* token(exchange);

    assert.deepStrictEqual(
      {
        ...response,
        access_token: response.access_token.length,
        refresh_token: response.refresh_token.length,
      },
      {
        access_token: 43,
        expires_in: 3600,
        refresh_token: 43,
        scope: "todos:list todos:write",
        token_type: "Bearer",
      },
    );
  }).pipe(withApi()),
);

it.effect("gives every token a refresh token of its own", () =>
  Effect.gen(function* givesEveryTokenRefresh() {
    const clientId = anAiClient();
    const first = yield* token(yield* approvedCode(requestOf(clientId)));
    const second = yield* token(yield* approvedCode(requestOf(clientId)));

    assert.notStrictEqual(first.refresh_token, second.refresh_token);
    assert.notStrictEqual(first.refresh_token, first.access_token);
  }).pipe(withApi()),
);

it.effect("exchanges a code for an AI Client on this machine at the port it came back on", () =>
  Effect.gen(function* exchangesCodeAIClient() {
    const clientId = anAiClient({ redirect_uris: ["http://localhost/callback"] });

    const exchange = yield* approvedCode(
      requestOf(clientId, { redirect_uri: "http://localhost:51234/callback" }),
    );

    assert.strictEqual((yield* token(exchange)).token_type, "Bearer");
  }).pipe(withApi()),
);

it.effect("refuses the code of an AI Client on this machine at another port", () =>
  Effect.gen(function* refusesCodeAIClient() {
    const clientId = anAiClient({ redirect_uris: ["http://localhost/callback"] });

    const exchange = yield* approvedCode(
      requestOf(clientId, { redirect_uri: "http://localhost:51234/callback" }),
    );

    assert.strictEqual(
      yield* tokenRefusal({ ...exchange, redirect_uri: "http://localhost:40001/callback" }),
      "invalid_grant",
    );
  }).pipe(withApi()),
);

it.effect("exchanging one code leaves the other codes of the User", () =>
  Effect.gen(function* exchangingOneCodeLeaves() {
    const clientId = anAiClient();
    const first = yield* approvedCode(requestOf(clientId));
    const second = yield* approvedCode(requestOf(clientId));

    yield* token(second);

    assert.strictEqual((yield* token(first)).token_type, "Bearer");
  }).pipe(withApi()),
);

it.effect("exchanges a code once", () =>
  Effect.gen(function* exchangesCodeOnce() {
    const exchange = yield* approvedCode(requestOf(anAiClient()));
    yield* token(exchange);

    assert.strictEqual(yield* tokenRefusal(exchange), "invalid_grant");
  }).pipe(withApi()),
);

it.effect("refuses a code past its minute", () =>
  Effect.gen(function* refusesCodePastMinute() {
    const exchange = yield* approvedCode(requestOf(anAiClient()));

    yield* TestClock.adjust("61 seconds");

    assert.strictEqual(yield* tokenRefusal(exchange), "invalid_grant");
  }).pipe(withApi()),
);

it.effect.each([
  ["another grant type", { grant_type: "client_credentials" }, "unsupported_grant_type"],
  ["no grant type", { grant_type: undefined }, "invalid_request"],
  ["no code", { code: undefined }, "invalid_request"],
  ["a code Quack never gave", { code: "not-a-code-of-quack" }, "invalid_grant"],
  ["no verifier", { code_verifier: undefined }, "invalid_request"],
  [
    "a verifier that does not answer the challenge",
    { code_verifier: `${codeVerifier}x` },
    "invalid_grant",
  ],
  ["another redirect URI", { redirect_uri: "https://claude.ai/other" }, "invalid_grant"],
  ["another AI Client", { client_id: "https://evil.example.com/client.json" }, "invalid_grant"],
  ["another resource", { resource: "https://other.test/api/mcp" }, "invalid_target"],
  ["no resource", { resource: undefined }, "invalid_target"],
] as const)("refuses a code exchanged with %s", ([_label, change, error]) =>
  Effect.gen(function* invalidGrant() {
    const exchange = yield* approvedCode(requestOf(anAiClient()));

    const changed = Object.fromEntries(
      Object.entries({ ...exchange, ...change }).filter(
        ([, value]: readonly [string, unknown]) => value !== undefined,
      ),
    );

    assert.strictEqual(yield* tokenRefusal(changed), error);
  }).pipe(withApi()),
);

it.effect("a refused exchange spends the code", () =>
  Effect.gen(function* refusedExchangeSpendsCode() {
    const exchange = yield* approvedCode(requestOf(anAiClient()));
    yield* tokenRefusal({ ...exchange, code_verifier: `${codeVerifier}x` });

    assert.strictEqual(yield* tokenRefusal(exchange), "invalid_grant");
  }).pipe(withApi()),
);

it.effect(
  "a code gives no more than was approved with it, though the User approved more since",
  () =>
    Effect.gen(function* codeGivesNoMore() {
      const clientId = anAiClient();
      const narrow = yield* approvedCode(requestOf(clientId, { scope: "todos:list" }));
      yield* approvedCode(requestOf(clientId, { scope: "todos:list todos:delete" }));

      const response = yield* token(narrow);

      assert.strictEqual(response.scope, "todos:list");
      assert.deepStrictEqual(yield* permissionsOf(response.access_token), ["todos:list"]);
    }).pipe(withApi()),
);

it.effect("a token opens nothing once the User approves the AI Client again", () =>
  Effect.gen(function* tokenOpensNothingOnce() {
    const clientId = anAiClient();
    const wide = yield* approvedCode(requestOf(clientId, { scope: "todos:list todos:delete" }));
    const { access_token } = yield* token(wide);

    yield* approvedCode(requestOf(clientId, { scope: "todos:list" }));
    const error = yield* Effect.flip(permissionsOf(access_token));

    assert.strictEqual(error._tag, "Unauthenticated");
  }).pipe(withApi()),
);

it.effect(
  "an expired code and an unknown one are refused alike, and an expired one stays spent",
  () =>
    Effect.gen(function* expiredCodeUnknownOne() {
      const exchange = yield* approvedCode(requestOf(anAiClient()));
      yield* TestClock.adjust("61 seconds");

      assert.strictEqual(yield* tokenRefusal(exchange), "invalid_grant");
      assert.strictEqual(
        yield* tokenRefusal({ ...exchange, code: "not-a-code-of-quack" }),
        "invalid_grant",
      );
      assert.strictEqual(yield* tokenRefusal(exchange), "invalid_grant");
    }).pipe(withApi()),
);
