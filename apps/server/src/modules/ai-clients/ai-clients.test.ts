import { assert, it } from "@effect/vitest";
import { AiClientId, GrantId } from "@quack/contracts/grants/grant";
import type { AuthorizationRequestParams } from "@quack/contracts/oauth/authorization-request";
import type { AuthorizationErrorCode } from "@quack/contracts/oauth/oauth-errors";
import type { TokenRequestParams } from "@quack/contracts/oauth/token-request";
import type { Permission } from "@quack/contracts/permission";
import {
  Context,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Layer,
  Redacted,
} from "effect";
import type { Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { SecureRandom } from "effect/crypto";
import { TestClock } from "effect/testing";

import { grantModelWalks, isLive } from "#/modules/ai-clients/grant-model.ts";
import { Grants } from "#/modules/ai-clients/index.ts";
import { aUser, setGrantsExpiry, setStatus, signedIn, testApi } from "#/modules/testing/index.ts";

const publicOrigin = "https://quack.test";

const resource = `${publicOrigin}/api/mcp`;

/** What the AI Clients' servers answer, by URL. Each test serves its own URLs: tests run shuffled. */
const served = new Map<string, () => Response>();

const fetched: HttpClientRequest.HttpClientRequest[] = [];

function fetchesOf(url: string) {
  return fetched.filter((request) => request.url === url).length;
}

function serve(url: string, answer: () => Response) {
  return served.set(url, answer);
}

// A field set to undefined is left out of the JSON: how a test serves a document without it.
type DocumentFields = Readonly<Record<string, Schema.Json | undefined>>;

function json(body: DocumentFields, headers: Record<string, string> = {}) {
  return Response.json(body, { headers });
}

function documentOf(clientId: string, fields: DocumentFields = {}) {
  return {
    client_id: clientId,
    client_name: "Claude",
    redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
    token_endpoint_auth_method: "none",
    ...fields,
  };
}

/** Serves the document of a new AI Client, unique to the test, and answers its URL. */
function anAiClient(fields: DocumentFields = {}, headers: Record<string, string> = {}) {
  const clientId = `https://ai-${SecureRandom.uuidV4Unsafe()}.example.com/oauth/client.json`;
  serve(clientId, () => json(documentOf(clientId, fields), headers));

  return clientId;
}

/** Completed when a request reaches a URL that never answers, by URL. */
const silentReached = new Map<string, Deferred.Deferred<void>>();

const StubHttpClient = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make((request) =>
    Effect.suspend(() => {
      fetched.push(request);
      const answer = served.get(request.url);

      const reached = silentReached.get(request.url);

      if (answer !== undefined)
        return Effect.succeed(HttpClientResponse.fromWeb(request, answer()));

      return reached === undefined
        ? Effect.never
        : Effect.andThen(Deferred.done(reached, Exit.void), Effect.never);
    }),
  ),
);

function requestOf(clientId: string, params: AuthorizationRequestParams = {}) {
  return {
    client_id: clientId,
    code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    code_challenge_method: "S256",
    redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    resource,
    response_type: "code",
    scope: "todos:list todos:write",
    ...params,
  };
}

/** A User of the test's own, signed in, with a client of the endpoints AI Clients and their settings call. */
const aSignedInUser = Effect.gen(function* aSignedInUser() {
  const user = yield* aUser();

  return { api: yield* signedIn(user, ["oauth", "grants"]), user };
});

type SignedInUser = Effect.Success<typeof aSignedInUser>;

/**
 * The User whose browser the helpers below call from: one Session, so the CSRF token of the consent page they
 * read is the one their decision sends back.
 */
class Browser extends Context.Service<Browser, SignedInUser>()("ai-clients.test/Browser") {}

const client = Browser.pipe(Effect.map(({ api }) => api));

/** Runs `effect` in the browser of `user`. */
function as(user: SignedInUser) {
  return <Success, Failure, Requirements>(effect: Effect.Effect<Success, Failure, Requirements>) =>
    Effect.provideService(effect, Browser, user);
}

function check(payload: AuthorizationRequestParams) {
  return client.pipe(Effect.flatMap((api) => api.oauth.checkAuthorization({ payload })));
}

function refusal(payload: AuthorizationRequestParams) {
  return check(payload).pipe(
    Effect.flip,
    Effect.map((error) => {
      assert.strictEqual(error._tag, "AuthorizationRequestRefused");

      return error._tag === "AuthorizationRequestRefused"
        ? { error: error.error, redirect_uri: error.redirect_uri }
        : undefined;
    }),
  );
}

const listGrants = client.pipe(Effect.flatMap((api) => api.grants.list()));

function revokeGrant(id: GrantId) {
  return client.pipe(Effect.flatMap((api) => api.grants.revoke({ params: { id } })));
}

function changePermissions(id: GrantId, permissions: readonly [Permission, ...Permission[]]) {
  return client.pipe(
    Effect.flatMap((api) =>
      api.grants.changePermissions({ params: { id }, payload: { permissions } }),
    ),
  );
}

/** The User's Grant to the AI Client, as their settings list it. */
function grantListed(clientId: string) {
  return listGrants.pipe(
    Effect.map((grants) => grants.find((grant) => grant.aiClient.id === clientId)),
  );
}

// Under the Session's extension threshold, so a call at each step extends the Session before it ends.
const step = Duration.days(14);

/** Lets `days` pass for the User, who calls their settings at least every two weeks: their Session lasts. */
function daysLater(days: number) {
  return Effect.gen(function* runDaysLater() {
    for (let left = Duration.days(days); Duration.isGreaterThan(left, Duration.zero);) {
      const next = Duration.min(left, step);
      yield* listGrants;
      yield* TestClock.adjust(next);
      left = Duration.subtract(left, next);
    }
  });
}

function aiClientsApi(env: Record<string, string>) {
  return testApi({ env: { PUBLIC_URL: publicOrigin, ...env }, httpClient: StubHttpClient });
}

/** A fresh database and services of the test's own, with the attempt limits of `env`, and a User signed in. */
function withLimits(env: Record<string, string> = {}) {
  const api = aiClientsApi(env);

  return Effect.provide(Layer.effect(Browser, aSignedInUser).pipe(Layer.provideMerge(api)));
}

/** A fresh database and services of the test's own, with limits no test reaches unless it means to. */
function withApi(env: Record<string, string> = {}) {
  return withLimits({
    CLIENT_DOCUMENT_FETCHES_PER_USER: "10000",
    TOKEN_FAILURES_PER_IP: "10000",
    ...env,
  });
}

const redirectUri = "https://claude.ai/api/mcp/auth_callback";

function approve(
  payload: AuthorizationRequestParams & {
    readonly csrfToken: string;
    readonly permissions: readonly Permission[];
  },
) {
  return client.pipe(Effect.flatMap((api) => api.oauth.approveAuthorization({ payload })));
}

/**
 * Checks the request as the consent page does, and answers it with the page's CSRF token and the Permissions the
 * User ticks: by default, those the request asks for.
 */
function onTheConsentPage(payload: AuthorizationRequestParams, ticked?: readonly Permission[]) {
  return Effect.map(check(payload), ({ csrfToken, permissions }) => ({
    ...payload,
    csrfToken,
    permissions: ticked ?? permissions,
  }));
}

function token(payload: TokenRequestParams) {
  return client.pipe(Effect.flatMap((api) => api.oauth.token({ payload })));
}

function tokenRefusal(payload: TokenRequestParams) {
  return token(payload).pipe(
    Effect.flip,
    Effect.map((error) => (error._tag === "TokenRequestRefused" ? error.error : error._tag)),
  );
}

/** The verifier of the challenge `requestOf` sends (RFC 7636 appendix B). */
const codeVerifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

/**
 * The User approves the request, with the Permissions they tick (by default, those it asks for): answers the code, and the
 * token request that exchanges it.
 */
function approvedCode(params: ReturnType<typeof requestOf>, ticked?: readonly Permission[]) {
  return Effect.gen(function* runApprovedCode() {
    const decision = yield* onTheConsentPage(params, ticked);
    const code = new URL((yield* approve(decision)).redirectTo).searchParams.get("code") ?? "";

    return {
      client_id: params.client_id,
      code,
      code_verifier: codeVerifier,
      grant_type: "authorization_code",
      redirect_uri: params.redirect_uri,
      resource: params.resource,
    } satisfies TokenRequestParams;
  });
}

/** The Permissions an access token opens, as `/api/mcp` will act with them. */
function permissionsOf(accessToken: string) {
  return Effect.gen(function* runPermissionsOf() {
    const { permissions } = yield* (yield* Grants).authenticate(Redacted.make(accessToken));

    return [...permissions].toSorted();
  });
}

/** Whether `/api/mcp` takes the access token. */
function opens(accessToken: string) {
  return permissionsOf(accessToken).pipe(
    Effect.as(true),
    Effect.catchTag("Unauthenticated", () => Effect.succeed(false)),
  );
}

/** The User approves a new AI Client and it exchanges the code: answers the tokens, and its client id. */
function tokensOfANewAiClient(scope = "todos:list todos:write") {
  return Effect.gen(function* runTokensOfANewAiClient() {
    const clientId = anAiClient();
    const tokens = yield* token(yield* approvedCode(requestOf(clientId, { scope })));

    return { clientId, ...tokens };
  });
}

/** The refresh of `tokens`: a field `change` sets to undefined is left out. */
function refreshing(
  { clientId, refresh_token }: { clientId: string; refresh_token: string },
  change: Readonly<Record<string, string | undefined>> = {},
): TokenRequestParams {
  return Object.fromEntries(
    Object.entries<string | undefined>({
      client_id: clientId,
      grant_type: "refresh_token",
      refresh_token,
      resource,
      ...change,
    }).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

/** "ok" when the token endpoint answers tokens, "refused" when it answers `invalid_grant`, the error otherwise. */
function answerOf(
  payload: TokenRequestParams,
  received?: (tokens: Effect.Success<ReturnType<typeof token>>) => void,
) {
  return token(payload).pipe(
    Effect.map((tokens) => {
      received?.(tokens);

      return "ok";
    }),
    Effect.catchTag("TokenRequestRefused", ({ error }) =>
      Effect.succeed(error === "invalid_grant" ? "refused" : error),
    ),
  );
}

it.effect("answers with what the consent page shows of a valid request", () =>
  Effect.gen(function* answersWhatConsentPage() {
    const clientId = anAiClient();

    const request = yield* check(requestOf(clientId));

    assert.deepStrictEqual(request.aiClient, {
      host: new URL(clientId).hostname,
      id: clientId,
      name: "Claude",
    });
    assert.strictEqual(request.redirectHost, "claude.ai");
    assert.isFalse(request.loopbackOnly);
    assert.deepStrictEqual(request.permissions, ["todos:list", "todos:write"]);
    assert.deepStrictEqual(request.grantablePermissions, [
      "todos:list",
      "todos:write",
      "todos:delete",
    ]);
    assert.isNull(request.grantedPermissions);
    assert.isFalse(request.consentRemembered);
  }).pipe(withApi()),
);

it.effect("asks for the document as JSON", () =>
  Effect.gen(function* asksDocumentJSON() {
    const clientId = anAiClient();

    yield* check(requestOf(clientId));

    const request = fetched.find(({ url }) => url === clientId);
    assert.strictEqual(request?.method, "GET");
    assert.strictEqual(request?.headers["accept"], "application/json");
  }).pipe(withApi()),
);

it.effect("refuses a client_id that is no https URL with a path, before it fetches anything", () =>
  Effect.gen(function* refusesClientIdNo() {
    const refused = [
      "not a url",
      "http://ai.example.com/client.json",
      "http://localhost:6274/client.json",
      "https://user:secret@ai.example.com/client.json",
      "https://ai.example.com/client.json#fragment",
      "https://ai.example.com/",
      `${publicOrigin}/client.json`,
    ];

    for (const clientId of refused) {
      serve(clientId, () => json(documentOf(clientId)));
      assert.deepStrictEqual(yield* refusal(requestOf(clientId)), {
        error: "invalid_client",
        redirect_uri: undefined,
      });
      assert.strictEqual(fetchesOf(clientId), 0, clientId);
    }

    const { client_id: _clientId, ...withoutClientId } = requestOf("");
    assert.strictEqual((yield* refusal(withoutClientId))?.error, "invalid_request");
  }).pipe(withApi()),
);

it.effect(
  "refuses an AI Client whose document cannot be fetched, and fetches it again next time",
  () =>
    Effect.gen(function* refusesAIClientWhose() {
      const failing = {
        notFound: () => new Response("", { status: 404 }),
        notJson: () =>
          new Response("<html></html>", { headers: { "cache-control": "max-age=60" } }),
        redirect: () =>
          new Response("", { headers: { location: "https://ai.example.com/" }, status: 302 }),
        tooLarge: () =>
          json(
            { ...documentOf("x"), padding: "x".repeat(5 * 1024) },
            { "cache-control": "max-age=60" },
          ),
        tooLargeUndeclared: () =>
          new Response(
            new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode("x".repeat(6 * 1024)));
                controller.close();
              },
            }),
          ),
      };

      for (const [name, answer] of Object.entries(failing)) {
        const clientId = `https://ai-${SecureRandom.uuidV4Unsafe()}.example.com/${name}.json`;
        serve(clientId, answer);

        assert.deepStrictEqual(yield* refusal(requestOf(clientId)), {
          error: "invalid_client",
          redirect_uri: undefined,
        });
        yield* refusal(requestOf(clientId));
        assert.strictEqual(fetchesOf(clientId), 2, name);
      }
    }).pipe(withApi()),
);

it.effect("refuses an AI Client whose server does not answer in time", () =>
  Effect.gen(function* refusesAIClientWhose() {
    const clientId = "https://silent.example.com/client.json";

    const reached: Deferred.Deferred<void> = Deferred.makeUnsafe();
    silentReached.set(clientId, reached);

    const fiber = yield* Effect.forkChild(refusal(requestOf(clientId)));

    // The request reaches the AI Client's server after the Session is read from the database: time passes once it has.
    yield* Deferred.await(reached);
    yield* TestClock.adjust("5 seconds");

    assert.strictEqual((yield* Fiber.join(fiber))?.error, "invalid_client");
  }).pipe(withApi()),
);

it.effect(
  "refuses a document that is not the AI Client's, or that an AI Client with a secret serves",
  () =>
    Effect.gen(function* refusesDocumentNotAI() {
      const invalid = [
        { client_id: "https://elsewhere.example.com/client.json" },
        { client_name: undefined },
        { client_name: "" },
        { redirect_uris: undefined },
        { redirect_uris: [] },
        { token_endpoint_auth_method: "client_secret_basic" },
        { token_endpoint_auth_method: "client_secret_post" },
      ];

      for (const fields of invalid) {
        const clientId = anAiClient(fields);
        assert.deepStrictEqual(
          yield* refusal(requestOf(clientId)),
          { error: "invalid_client", redirect_uri: undefined },
          JSON.stringify(fields),
        );
      }
    }).pipe(withApi()),
);

it.effect(
  "refuses a redirect_uri the document does not list, and does not send the error to it",
  () =>
    Effect.gen(function* refusesRedirectUriDocument() {
      const clientId = anAiClient();

      for (const redirect_uri of ["https://evil.example.com/callback", `${redirectUri}/more`]) {
        assert.deepStrictEqual(yield* refusal(requestOf(clientId, { redirect_uri })), {
          error: "invalid_request",
          redirect_uri: undefined,
        });
      }
    }).pipe(withApi()),
);

it.effect(
  "matches a loopback redirect_uri on any port, and warns when every redirect is loopback",
  () =>
    Effect.gen(function* matchesLoopbackRedirectUri() {
      const clientId = anAiClient({
        redirect_uris: ["http://localhost/callback", "http://127.0.0.1:3118/callback"],
      });

      const onLocalhost = yield* check(
        requestOf(clientId, { redirect_uri: "http://localhost:51234/callback" }),
      );

      const on127 = yield* check(
        requestOf(clientId, { redirect_uri: "http://127.0.0.1:4000/callback" }),
      );

      const otherPath = yield* refusal(
        requestOf(clientId, { redirect_uri: "http://localhost:51234/other" }),
      );

      assert.strictEqual(onLocalhost.redirectHost, "localhost");
      assert.isTrue(onLocalhost.loopbackOnly);
      assert.strictEqual(on127.redirectHost, "127.0.0.1");
      assert.strictEqual(otherPath?.error, "invalid_request");
    }).pipe(withApi()),
);

it.effect(
  "refuses a request with no S256 code challenge, another resource, or another response_type, back to the AI Client",
  () =>
    Effect.gen(function* refusesRequestNoS256() {
      const clientId = anAiClient();

      const invalid: readonly [Record<string, string | undefined>, AuthorizationErrorCode][] = [
        [{ response_type: "token" }, "unsupported_response_type"],
        [{ code_challenge_method: "plain" }, "invalid_request"],
        [{ code_challenge: undefined }, "invalid_request"],
        [{ code_challenge: "too-short" }, "invalid_request"],
        [{ resource: `${publicOrigin}/api` }, "invalid_target"],
        [{ resource: undefined }, "invalid_target"],
      ];

      for (const [params, error] of invalid) {
        // An `undefined` leaves the parameter out of the request.
        const request: AuthorizationRequestParams = Object.fromEntries(
          Object.entries<string | undefined>({ ...requestOf(clientId), ...params }).filter(
            (entry): entry is [string, string] => entry[1] !== undefined,
          ),
        );

        assert.deepStrictEqual(yield* refusal(request), { error, redirect_uri: redirectUri });
      }
    }).pipe(withApi()),
);

it.effect("asks only for Permissions an AI Client may hold, once each", () =>
  Effect.gen(function* asksOnlyPermissionsAI() {
    const clientId = anAiClient();

    for (const scope of ["users:list", "todos:list users:list", "todos:read", "", "  "]) {
      assert.deepStrictEqual(yield* refusal(requestOf(clientId, { scope })), {
        error: "invalid_scope",
        redirect_uri: redirectUri,
      });
    }

    const request = yield* check(
      requestOf(clientId, { scope: "todos:delete  todos:list todos:delete" }),
    );

    assert.deepStrictEqual(request.permissions, ["todos:list", "todos:delete"]);
  }).pipe(withApi()),
);

it.effect("reuses a document as long as its Cache-Control says", () =>
  Effect.gen(function* reusesDocumentLongCache() {
    const cached = anAiClient({}, { "cache-control": "public, max-age=60" });
    const notStored = anAiClient({}, { "cache-control": "no-store" });
    const silent = anAiClient();

    for (const clientId of [cached, notStored, silent]) {
      yield* check(requestOf(clientId));
      yield* check(requestOf(clientId));
    }

    assert.strictEqual(fetchesOf(cached), 1);
    assert.strictEqual(fetchesOf(notStored), 2);
    assert.strictEqual(fetchesOf(silent), 2);

    yield* TestClock.adjust("61 seconds");
    yield* check(requestOf(cached));
    assert.strictEqual(fetchesOf(cached), 2);
  }).pipe(withApi()),
);

it.effect("reuses a document until it Expires, for its s-maxage, and less its Age", () =>
  Effect.gen(function* reusesDocumentUntilExpires() {
    const date = "Sun, 01 Nov 2026 10:00:00 GMT";
    const expiring = anAiClient({}, { date, expires: "Sun, 01 Nov 2026 10:00:30 GMT" });
    const shared = anAiClient({}, { "cache-control": "max-age=0, s-maxage=30" });
    const aged = anAiClient({}, { age: "30", "cache-control": "max-age=30" });

    for (const clientId of [expiring, shared, aged]) {
      yield* check(requestOf(clientId));
      yield* check(requestOf(clientId));
    }

    assert.strictEqual(fetchesOf(expiring), 1);
    assert.strictEqual(fetchesOf(shared), 1);
    assert.strictEqual(fetchesOf(aged), 2);

    yield* TestClock.adjust("31 seconds");
    yield* check(requestOf(expiring));
    yield* check(requestOf(shared));
    assert.strictEqual(fetchesOf(expiring), 2);
    assert.strictEqual(fetchesOf(shared), 2);
  }).pipe(withApi()),
);

it.effect("accepts an http document on this machine, but no other http one", () =>
  Effect.gen(function* acceptsHttpDocumentMachine() {
    const local = "http://localhost:6274/oauth/client.json";
    const remote = "http://ai.example.com/oauth/client.json";
    serve(local, () => json(documentOf(local)));
    serve(remote, () => json(documentOf(remote)));

    const request = yield* check(requestOf(local));

    assert.strictEqual(request.aiClient.host, "localhost");
    assert.strictEqual((yield* refusal(requestOf(remote)))?.error, "invalid_client");
  }).pipe(withApi({ AI_CLIENT_LOOPBACK_HTTP: "true" })),
);

function deny(payload: AuthorizationRequestParams & { readonly csrfToken: string }) {
  return client.pipe(Effect.flatMap((api) => api.oauth.denyAuthorization({ payload })));
}

it.effect(
  "approving sends the User back to the AI Client with a code, the state, and Quack as the issuer",
  () =>
    Effect.gen(function* approvingSendsUserBack() {
      const clientId = anAiClient();
      const decision = yield* onTheConsentPage(requestOf(clientId, { state: "xyz 123" }));

      const { redirectTo } = yield* approve(decision);

      const url = new URL(redirectTo);
      assert.strictEqual(`${url.origin}${url.pathname}`, redirectUri);
      assert.strictEqual(url.searchParams.get("state"), "xyz 123");
      assert.strictEqual(url.searchParams.get("iss"), publicOrigin);
      assert.isNull(url.searchParams.get("error"));
      assert.match(url.searchParams.get("code") ?? "", /^[A-Za-z0-9_-]{43}$/u);
    }).pipe(withApi()),
);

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
  { asked: "todos:list todos:write", case: "fewer", ticked: ["todos:write"] },
  { asked: "todos:list", case: "more", ticked: ["todos:delete", "todos:list"] },
] as const)(
  "the Grant and its tokens hold what the User ticked, $case than asked, and the scope names it",
  ({ asked, ticked }) =>
    Effect.gen(function* grantTokensHoldWhat() {
      const clientId = anAiClient();
      const exchange = yield* approvedCode(requestOf(clientId, { scope: asked }), ticked);

      const grant = yield* grantListed(clientId);
      const response = yield* token(exchange);

      const expected: readonly Permission[] =
        ticked.length === 1 ? ["todos:write"] : ["todos:list", "todos:delete"];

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

      assert.deepStrictEqual(
        error._tag === "AuthorizationRequestRefused" ? error.error : error._tag,
        "invalid_scope",
      );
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
      Object.entries({ ...exchange, ...change }).filter(([, value]) => value !== undefined),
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

it.effect("lists the Grants of the Current User, as the AI Clients section shows them", () =>
  Effect.gen(function* listsGrantsCurrentUser() {
    const clientId = anAiClient();
    const now = yield* DateTime.now;
    yield* approvedCode(requestOf(clientId));

    const grant = yield* grantListed(clientId);

    assert.deepStrictEqual(
      grant && {
        aiClient: grant.aiClient,
        expiresAt: grant.expiresAt,
        lastUsedAt: grant.lastUsedAt,
        loopbackOnly: grant.loopbackOnly,
        permissions: grant.permissions,
      },
      {
        aiClient: {
          host: new URL(clientId).hostname,
          id: AiClientId.make(clientId),
          name: "Claude",
        },
        expiresAt: DateTime.add(now, { days: 30 }),
        lastUsedAt: null,
        loopbackOnly: false,
        permissions: ["todos:list", "todos:write"],
      },
    );
  }).pipe(withApi()),
);

it.effect("says when an AI Client comes back on this machine", () =>
  Effect.gen(function* saysWhenAIClient() {
    const clientId = anAiClient({ redirect_uris: ["http://localhost/callback"] });
    yield* approvedCode(requestOf(clientId, { redirect_uri: "http://localhost:51234/callback" }));

    assert.isTrue((yield* grantListed(clientId))?.loopbackOnly);
  }).pipe(withApi()),
);

it.effect("lists no Grant of another User, and no expired one", () =>
  Effect.gen(function* listsNoGrantAnother() {
    const expiring = anAiClient();
    const live = anAiClient();
    const others = anAiClient();
    yield* approvedCode(requestOf(expiring));
    yield* daysLater(15);
    yield* approvedCode(requestOf(live));
    yield* approvedCode(requestOf(others)).pipe(as(yield* aSignedInUser));

    yield* daysLater(15);

    assert.deepStrictEqual(
      (yield* listGrants).map(({ aiClient }) => aiClient.id),
      [live],
    );
  }).pipe(withApi()),
);

it.effect("lists the Grants last used first, then those never used", () =>
  Effect.gen(function* listsGrantsLastUsed() {
    const first = yield* tokensOfANewAiClient();
    const second = yield* tokensOfANewAiClient();
    const never = yield* tokensOfANewAiClient();

    yield* opens(second.access_token);
    yield* TestClock.adjust("1 minute");
    yield* opens(first.access_token);

    assert.deepStrictEqual(
      (yield* listGrants).map(({ aiClient }) => aiClient.id),
      [first.clientId, second.clientId, never.clientId],
    );
  }).pipe(withApi()),
);

it.effect("approving the AI Client again keeps when its Grant was last used", () =>
  Effect.gen(function* approvingAIClientAgain() {
    const tokens = yield* tokensOfANewAiClient();
    const used = yield* DateTime.now;
    yield* opens(tokens.access_token);
    yield* TestClock.adjust("1 minute");

    yield* approvedCode(requestOf(tokens.clientId));

    assert.deepStrictEqual((yield* grantListed(tokens.clientId))?.lastUsedAt, used);
  }).pipe(withApi()),
);

it.effect("tells when the AI Client last used its Grant, to the minute", () =>
  Effect.gen(function* tellsWhenAIClient() {
    const tokens = yield* tokensOfANewAiClient();
    const first = yield* DateTime.now;

    yield* opens(tokens.access_token);
    assert.deepStrictEqual((yield* grantListed(tokens.clientId))?.lastUsedAt, first);

    yield* TestClock.adjust("59 seconds");
    yield* opens(tokens.access_token);
    assert.deepStrictEqual((yield* grantListed(tokens.clientId))?.lastUsedAt, first);

    yield* TestClock.adjust("1 second");
    yield* opens(tokens.access_token);
    assert.deepStrictEqual(
      (yield* grantListed(tokens.clientId))?.lastUsedAt,
      DateTime.add(first, { minutes: 1 }),
    );
  }).pipe(withApi()),
);

it.effect("revoking a Grant cuts its AI Client off at once", () =>
  Effect.gen(function* revokingGrantCutsAI() {
    const tokens = yield* tokensOfANewAiClient();
    const grant = yield* grantListed(tokens.clientId);

    yield* revokeGrant(grant?.id ?? GrantId.make(""));

    assert.isUndefined(yield* grantListed(tokens.clientId));
    assert.isFalse(yield* opens(tokens.access_token));
    assert.strictEqual(yield* tokenRefusal(refreshing(tokens)), "invalid_grant");
  }).pipe(withApi()),
);

it.effect(
  "revoking one Grant, or approving its AI Client again, leaves the User's other Grants be",
  () =>
    Effect.gen(function* revokingOneGrantOr() {
      const revoked = yield* tokensOfANewAiClient();
      const approvedAgain = yield* tokensOfANewAiClient();
      const other = yield* tokensOfANewAiClient();

      yield* revokeGrant((yield* grantListed(revoked.clientId))?.id ?? GrantId.make(""));
      yield* approvedCode(requestOf(approvedAgain.clientId));

      assert.isFalse(yield* opens(approvedAgain.access_token));
      assert.isTrue(yield* opens(other.access_token));
      const refreshed = yield* token(refreshing(other));

      assert.isTrue(yield* opens(refreshed.access_token));
    }).pipe(withApi()),
);

it.effect("a refresh racing the revocation of its Grant leaves no token that opens", () =>
  Effect.gen(function* refreshRacingRevocationGrant() {
    const tokens = yield* tokensOfANewAiClient();
    const id = (yield* grantListed(tokens.clientId))?.id ?? GrantId.make("");
    const refreshed: string[] = [];

    yield* Effect.all(
      [
        revokeGrant(id),
        answerOf(refreshing(tokens), ({ access_token }) => {
          refreshed.push(access_token);
        }),
      ],
      { concurrency: "unbounded" },
    );

    assert.isUndefined(yield* grantListed(tokens.clientId));
    assert.isFalse(yield* opens(tokens.access_token));

    for (const access of refreshed) {
      assert.isFalse(yield* opens(access));
    }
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

it.effect("refuses to revoke a Grant of another User, and leaves it be", () =>
  Effect.gen(function* refusesRevokeGrantAnother() {
    const another = yield* aSignedInUser;
    const clientId = anAiClient();
    yield* approvedCode(requestOf(clientId)).pipe(as(another));
    const others = yield* grantListed(clientId).pipe(as(another));

    for (const id of [others?.id ?? GrantId.make(""), GrantId.make("unknown")]) {
      const error = yield* Effect.flip(revokeGrant(id));
      assert.strictEqual(error._tag, "GrantNotFound");
    }

    assert.deepStrictEqual(yield* grantListed(clientId).pipe(as(another)), others);
  }).pipe(withApi()),
);

it.effect(
  "removing Permissions of a Grant takes them from its tokens at once, and from those of a refresh",
  () =>
    Effect.gen(function* removingPermissionsGrantTakes() {
      const tokens = yield* tokensOfANewAiClient("todos:list todos:write todos:delete");
      const grant = yield* grantListed(tokens.clientId);

      const changed = yield* changePermissions(grant?.id ?? GrantId.make(""), [
        "todos:list",
        "todos:write",
      ]);

      assert.deepStrictEqual(changed.permissions, ["todos:list", "todos:write"]);
      assert.deepStrictEqual((yield* grantListed(tokens.clientId))?.permissions, [
        "todos:list",
        "todos:write",
      ]);
      assert.deepStrictEqual(yield* permissionsOf(tokens.access_token), [
        "todos:list",
        "todos:write",
      ]);

      const refreshed = yield* token(refreshing(tokens));

      assert.strictEqual(refreshed.scope, "todos:list todos:write");
    }).pipe(withApi()),
);

it.effect(
  "adding Permissions to a Grant gives them to its tokens at once, and to those of a refresh",
  () =>
    Effect.gen(function* addingPermissionsGrantGives() {
      const tokens = yield* tokensOfANewAiClient("todos:list");
      const grant = yield* grantListed(tokens.clientId);

      const changed = yield* changePermissions(grant?.id ?? GrantId.make(""), [
        "todos:delete",
        "todos:list",
      ]);

      assert.deepStrictEqual(changed.permissions, ["todos:list", "todos:delete"]);
      assert.deepStrictEqual(yield* permissionsOf(tokens.access_token), [
        "todos:delete",
        "todos:list",
      ]);

      const refreshed = yield* token(refreshing(tokens));

      assert.strictEqual(refreshed.scope, "todos:list todos:delete");
    }).pipe(withApi()),
);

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

it.effect("remembers the consent to a request the Grant holds all of, though it holds more", () =>
  Effect.gen(function* remembersConsentRequestGrant() {
    const clientId = anAiClient();
    yield* approvedCode(requestOf(clientId, { scope: "todos:list" }), [
      "todos:list",
      "todos:write",
    ]);

    const asked = yield* check(requestOf(clientId, { scope: "todos:write" }));
    const more = yield* check(requestOf(clientId, { scope: "todos:write todos:delete" }));

    assert.isTrue(asked.consentRemembered);
    assert.isFalse(more.consentRemembered);
  }).pipe(withApi({ OAUTH_REMEMBER_CONSENT: "true" })),
);

it.effect(
  "remembers the consent of an AI Client on this machine that comes back on another port, not at another path",
  () =>
    Effect.gen(function* remembersConsentAIClient() {
      const clientId = anAiClient({
        redirect_uris: ["http://localhost/callback", "http://localhost/other"],
      });

      yield* approvedCode(requestOf(clientId, { redirect_uri: "http://localhost:51234/callback" }));

      const otherPort = yield* check(
        requestOf(clientId, { redirect_uri: "http://localhost:40001/callback" }),
      );

      const otherPath = yield* check(
        requestOf(clientId, { redirect_uri: "http://localhost:40001/other" }),
      );

      assert.isTrue(otherPort.consentRemembered);
      assert.isFalse(otherPath.consentRemembered);
    }).pipe(withApi({ OAUTH_REMEMBER_CONSENT: "true" })),
);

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

      assert.deepStrictEqual(
        { _tag: refused._tag, retryAfter: "retryAfter" in refused ? refused.retryAfter : 0 },
        { _tag: "TooManyAttempts", retryAfter: 900 - 290 },
      );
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
      assert.deepStrictEqual(
        { _tag: refused._tag, retryAfter: "retryAfter" in refused ? refused.retryAfter : 0 },
        { _tag: "TooManyAttempts", retryAfter: 600 },
      );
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

    assert.deepStrictEqual(
      [refusedCheck, refusedToken].map((error) => ({
        _tag: error._tag,
        retryAfter: "retryAfter" in error ? error.retryAfter : 0,
      })),
      [
        { _tag: "TooManyAttempts", retryAfter: 60 },
        { _tag: "TooManyAttempts", retryAfter: 30 },
      ],
    );
  }).pipe(
    withLimits({
      CLIENT_DOCUMENT_FETCHES_PER_USER: "1",
      CLIENT_DOCUMENT_FETCHES_PER_USER_WINDOW: "1 minute",
      TOKEN_FAILURES_PER_IP: "1",
      TOKEN_FAILURES_PER_IP_WINDOW: "30 seconds",
    }),
  ),
);

/** Whether the last token of `issued` opens, and `false` when none was issued. */
function lastOpens(issued: readonly { readonly access_token: string }[]): ReturnType<typeof opens> {
  const last = issued.at(-1);

  if (last === undefined) {
    return Effect.succeed(false);
  }

  return opens(last.access_token);
}

it.effect("refuses to give a Grant a Permission no Grant may hold, and leaves it be", () =>
  Effect.gen(function* refusesGiveGrantPermission() {
    const tokens = yield* tokensOfANewAiClient("todos:list todos:write");
    const id = (yield* grantListed(tokens.clientId))?.id ?? GrantId.make("");

    const error = yield* Effect.flip(changePermissions(id, ["todos:list", "users:list"]));

    assert.deepStrictEqual(
      error._tag === "PermissionNotGrantable" ? error.permission : error._tag,
      "users:list",
    );
    assert.deepStrictEqual((yield* grantListed(tokens.clientId))?.permissions, [
      "todos:list",
      "todos:write",
    ]);
  }).pipe(withApi()),
);

it.effect("refuses to change a Grant of another User, an expired one, or an unknown one", () =>
  Effect.gen(function* refusesChangeGrantAnother() {
    const another = yield* aSignedInUser;
    const ofAnother = anAiClient();
    yield* approvedCode(requestOf(ofAnother)).pipe(as(another));
    const others = yield* grantListed(ofAnother).pipe(as(another));
    const expiring = anAiClient();
    yield* approvedCode(requestOf(expiring));
    const expired = yield* grantListed(expiring);

    const emptyGrantId = GrantId.make("");

    function notFound(id: GrantId | undefined) {
      return Effect.map(
        Effect.flip(changePermissions(id ?? emptyGrantId, ["todos:list"])),
        ({ _tag }) => _tag,
      );
    }

    assert.strictEqual(yield* notFound(others?.id), "GrantNotFound");
    assert.strictEqual(yield* notFound(GrantId.make("unknown")), "GrantNotFound");
    assert.deepStrictEqual(yield* grantListed(ofAnother).pipe(as(another)), others);

    yield* daysLater(30);

    assert.strictEqual(yield* notFound(expired?.id), "GrantNotFound");
  }).pipe(withApi()),
);

it.effect("the Grant of an AI Client answers every transition of its model as the model does", () =>
  Effect.gen(function* grantAIClientAnswers() {
    for (const walk of grantModelWalks) {
      const clientId = anAiClient();
      const issued: { readonly access_token: string; readonly refresh_token: string }[] = [];
      let replaced = "";
      const taken: string[] = [];

      const steps = {
        approve: () =>
          Effect.flatMap(approvedCode(requestOf(clientId)), (exchange) =>
            answerOf(exchange, (received) => {
              issued.push(received);
            }),
          ),
        expire: () => daysLater(30).pipe(Effect.as("ok")),
        refresh: () => {
          const current = issued.at(-1)?.refresh_token ?? "";

          return answerOf(refreshing({ clientId, refresh_token: current }), (received) => {
            issued.push(received);
            replaced = current;
          });
        },
        replay: () => answerOf(refreshing({ clientId, refresh_token: replaced })),
        revoke: () =>
          Effect.flatMap(grantListed(clientId), (grant) =>
            revokeGrant(grant?.id ?? GrantId.make("")),
          ).pipe(Effect.as("ok")),
      };

      for (const { event, state } of walk) {
        taken.push(event.type);
        const answer = yield* steps[event.type]();

        assert.deepStrictEqual(
          {
            answer,
            listed: (yield* grantListed(clientId)) !== undefined,
            opens: yield* lastOpens(issued),
          },
          {
            answer: state.context.answer,
            listed: isLive(state),
            opens: isLive(state),
          },
          taken.join(" → "),
        );
      }
    }
  }).pipe(withApi()),
);
