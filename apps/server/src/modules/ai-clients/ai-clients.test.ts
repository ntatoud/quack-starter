import { assert, it } from "@effect/vitest";
import type { AuthorizationRequestParams } from "@quack/contracts/oauth/authorization-request";
import type {
  AuthorizationErrorCode,
  AuthorizationRequestRefused,
} from "@quack/contracts/oauth/oauth-errors";
import { Deferred, Effect, Fiber } from "effect";
import { SecureRandom } from "effect/crypto";
import { TestClock } from "effect/testing";
import {
  publicOrigin,
  fetched,
  fetchesOf,
  serve,
  documentOf,
  anAiClient,
  silentReached,
  requestOf,
  check,
  withApi,
  redirectUri,
  approve,
  onTheConsentPage,
  approvedCode,
} from "#/modules/ai-clients/ai-clients-fixtures.ts";
import type { CheckError, Browser } from "#/modules/ai-clients/ai-clients-fixtures.ts";

function refusal(
  payload: AuthorizationRequestParams,
): Effect.Effect<
  { error: AuthorizationErrorCode; redirect_uri: string | undefined },
  Exclude<CheckError, AuthorizationRequestRefused>,
  Browser
> {
  return check(payload).pipe(
    Effect.andThen(Effect.die("The request was not refused.")),
    Effect.catchTag("AuthorizationRequestRefused", ({ error, redirect_uri }) =>
      Effect.succeed({ error, redirect_uri }),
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
      serve(clientId, () => documentOf(clientId));
      assert.deepStrictEqual(yield* refusal(requestOf(clientId)), {
        error: "invalid_client",
        redirect_uri: undefined,
      });
      assert.strictEqual(fetchesOf(clientId), 0, clientId);
    }

    const { client_id: _clientId, ...withoutClientId } = requestOf("");
    assert.strictEqual((yield* refusal(withoutClientId)).error, "invalid_request");
  }).pipe(withApi()),
);

it.effect(
  "refuses an AI Client whose document cannot be fetched, and fetches it again next time",
  () =>
    Effect.gen(function* refusesAIClientWhose() {
      const failing = {
        notFound: (): Response => new Response("", { status: 404 }),
        notJson: (): Response =>
          new Response("<html></html>", { headers: { "cache-control": "max-age=60" } }),
        redirect: (): Response =>
          new Response("", { headers: { location: "https://ai.example.com/" }, status: 302 }),
        tooLarge: (): Response =>
          documentOf("x", { padding: "x".repeat(5 * 1024) }, { "cache-control": "max-age=60" }),
        tooLargeUndeclared: (): Response =>
          new Response(
            new ReadableStream({
              start(controller): void {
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

    assert.strictEqual((yield* Fiber.join(fiber)).error, "invalid_client");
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
      assert.strictEqual(otherPath.error, "invalid_request");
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
            (entry: readonly [string, string | undefined]): entry is readonly [string, string] =>
              entry[1] !== undefined,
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
    serve(local, () => documentOf(local));
    serve(remote, () => documentOf(remote));

    const request = yield* check(requestOf(local));

    assert.strictEqual(request.aiClient.host, "localhost");
    assert.strictEqual((yield* refusal(requestOf(remote))).error, "invalid_client");
  }).pipe(withApi({ AI_CLIENT_LOOPBACK_HTTP: "true" })),
);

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
