import type { AiClientId, Grant } from "@quack/contracts/grants/grant";
import type {
  Forbidden,
  TooManyAttempts,
  Unauthenticated,
} from "@quack/contracts/identity/identity-errors";
import type {
  AuthorizationApproval,
  AuthorizationRedirect,
  AuthorizationRequest,
  AuthorizationRequestParams,
} from "@quack/contracts/oauth/authorization-request";
import type {
  AuthorizationRequestRefused,
  InvalidCsrfToken,
  TokenRequestRefused,
} from "@quack/contracts/oauth/oauth-errors";
import type { TokenRequestParams, TokenResponse } from "@quack/contracts/oauth/token-request";
import type { Permission } from "@quack/contracts/permission";
import { Context, Deferred, Effect, Exit, Layer, Redacted } from "effect";
import type { Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientError, HttpClientRequest } from "effect/http";
import { SecureRandom } from "effect/crypto";
import { Grants } from "#/modules/ai-clients/index.ts";
import { aUser, signedIn, testApi } from "#/modules/testing/index.ts";
import type { TestApi, WithTestApi } from "#/modules/testing/index.ts";

const publicOrigin = "https://quack.test";

const resource = `${publicOrigin}/api/mcp`;

/** What the AI Clients' servers answer, by URL. Each test serves its own URLs: tests run shuffled. */
const served = new Map<string, () => Response>();

const fetched: HttpClientRequest.HttpClientRequest[] = [];

function fetchesOf(url: string): number {
  return fetched.filter((request) => request.url === url).length;
}

function serve(url: string, answer: () => Response): Map<string, () => Response> {
  return served.set(url, answer);
}

// A field set to undefined is left out of the JSON: how a test serves a document without it.
type DocumentFields = Readonly<Record<string, Schema.Json | undefined>>;

/** The answer of an AI Client's server with its document: the fields of a valid one, unless `fields` changes them. */
function documentOf(
  clientId: typeof AiClientId.Encoded,
  fields: DocumentFields = {},
  headers: Readonly<Record<string, string>> = {},
): Response {
  return Response.json(
    {
      client_id: clientId,
      client_name: "Claude",
      redirect_uris: ["https://claude.ai/api/mcp/auth_callback"],
      token_endpoint_auth_method: "none",
      ...fields,
    },
    { headers },
  );
}

/** Serves the document of a new AI Client, unique to the test, and answers its URL. */
function anAiClient(
  fields: DocumentFields = {},
  headers: Readonly<Record<string, string>> = {},
): string {
  const clientId = `https://ai-${SecureRandom.uuidV4Unsafe()}.example.com/oauth/client.json`;
  serve(clientId, () => documentOf(clientId, fields, headers));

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

      if (reached === undefined) return Effect.never;

      return Effect.andThen(Deferred.done(reached, Exit.void), Effect.never);
    }),
  ),
);

function requestOf(
  clientId: typeof AiClientId.Encoded,
  params: AuthorizationRequestParams = {},
): AuthorizationRequestParams &
  Required<Pick<AuthorizationRequestParams, "client_id" | "redirect_uri" | "resource">> {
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

type SignedInUser = Readonly<Effect.Success<typeof aSignedInUser>>;

/**
 * The User whose browser the helpers below call from: one Session, so the CSRF token of the consent page they
 * read is the one their decision sends back.
 */
class Browser extends Context.Service<Browser, SignedInUser>()("ai-clients.test/Browser") {}

const client = Browser.pipe(Effect.map(({ api }) => api));

type CallError = HttpClientError.HttpClientError | Schema.SchemaError | Unauthenticated | Forbidden;

type CheckError = CallError | TooManyAttempts | AuthorizationRequestRefused;

type DecisionError = CallError | AuthorizationRequestRefused | InvalidCsrfToken;

type ExchangeError =
  | HttpClientError.HttpClientError
  | Schema.SchemaError
  | TooManyAttempts
  | TokenRequestRefused;

/** Runs `effect` in the browser of `user`. */
function as(
  user: SignedInUser,
): <Success, Failure, Requirements>(
  effect: Effect.Effect<Success, Failure, Requirements>,
) => Effect.Effect<Success, Failure, Exclude<Requirements, Browser>> {
  return <Success, Failure, Requirements>(effect: Effect.Effect<Success, Failure, Requirements>) =>
    Effect.provideService(effect, Browser, user);
}

function check(
  payload: AuthorizationRequestParams,
): Effect.Effect<AuthorizationRequest, CheckError, Browser> {
  return client.pipe(Effect.flatMap((api) => api.oauth.checkAuthorization({ payload })));
}

const listGrants = client.pipe(Effect.flatMap((api) => api.grants.list()));

/** The User's Grant to the AI Client, as their settings list it. */
function grantListed(
  clientId: typeof AiClientId.Encoded,
): Effect.Effect<Grant | undefined, CallError, Browser> {
  return listGrants.pipe(
    Effect.map((grants) => grants.find((grant) => grant.aiClient.id === clientId)),
  );
}

function aiClientsApi(env: Readonly<Record<string, string>>): TestApi {
  return testApi({ env: { PUBLIC_URL: publicOrigin, ...env }, httpClient: StubHttpClient });
}

/** A fresh database and services of the test's own, with the attempt limits of `env`, and a User signed in. */
function withLimits(
  env: Readonly<Record<string, string>> = {},
): WithTestApi<Browser, Effect.Error<typeof aSignedInUser>> {
  const api = aiClientsApi(env);

  return Effect.provide(Layer.effect(Browser, aSignedInUser).pipe(Layer.provideMerge(api)));
}

/** A fresh database and services of the test's own, with limits no test reaches unless it means to. */
function withApi(
  env: Readonly<Record<string, string>> = {},
): WithTestApi<Browser, Effect.Error<typeof aSignedInUser>> {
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
): Effect.Effect<typeof AuthorizationRedirect.Type, DecisionError, Browser> {
  return client.pipe(Effect.flatMap((api) => api.oauth.approveAuthorization({ payload })));
}

/**
 * Checks the request as the consent page does, and answers it with the page's CSRF token and the Permissions the
 * User ticks: by default, those the request asks for.
 */
function onTheConsentPage(
  payload: AuthorizationRequestParams,
  ticked?: readonly Permission[],
): Effect.Effect<typeof AuthorizationApproval.Type, CheckError, Browser> {
  return Effect.map(check(payload), ({ csrfToken, permissions }) => ({
    ...payload,
    csrfToken,
    permissions: ticked ?? permissions,
  }));
}

function token(payload: TokenRequestParams): Effect.Effect<TokenResponse, ExchangeError, Browser> {
  return client.pipe(Effect.flatMap((api) => api.oauth.token({ payload })));
}

function tokenRefusal(
  payload: TokenRequestParams,
): Effect.Effect<TokenRequestRefused["error"] | ExchangeError["_tag"], TokenResponse, Browser> {
  return token(payload).pipe(
    Effect.flip,
    Effect.map((error) => {
      if (error._tag === "TokenRequestRefused") return error.error;

      return error._tag;
    }),
  );
}

/** The verifier of the challenge `requestOf` sends (RFC 7636 appendix B). */
const codeVerifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

/**
 * The User approves the request, with the Permissions they tick (by default, those it asks for): answers the code, and the
 * token request that exchanges it.
 */
function approvedCode(
  params: ReturnType<typeof requestOf>,
  ticked?: readonly Permission[],
): Effect.Effect<TokenRequestParams, CheckError | DecisionError, Browser> {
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
function permissionsOf(
  accessToken: string,
): Effect.Effect<Permission[], { readonly _tag: "Unauthenticated" }, Grants> {
  return Effect.gen(function* runPermissionsOf() {
    const { permissions } = yield* (yield* Grants).authenticate(Redacted.make(accessToken));

    return [...permissions].toSorted();
  });
}

/** Whether `/api/mcp` takes the access token. */
function opens(accessToken: string): Effect.Effect<boolean, never, Grants> {
  return permissionsOf(accessToken).pipe(
    Effect.as(true),
    Effect.catchTag("Unauthenticated", () => Effect.succeed(false)),
  );
}

/** The User approves a new AI Client and it exchanges the code: answers the tokens, and its client id. */
const tokensOfANewAiClient = Effect.fn("tokensOfANewAiClient")(function* tokensOfANewAiClient(
  permissions?: string,
) {
  const clientId = anAiClient();
  const params = requestOf(clientId, { scope: permissions ?? "todos:list todos:write" });
  const tokens = yield* token(yield* approvedCode(params));

  return { clientId, ...tokens };
});

/** The refresh of `tokens`: a field `change` sets to undefined is left out. */
function refreshing(
  {
    clientId,
    refresh_token,
  }: { readonly clientId: typeof AiClientId.Encoded; readonly refresh_token: string },
  change: Readonly<Record<string, string | undefined>> = {},
): TokenRequestParams {
  return Object.fromEntries(
    Object.entries<string | undefined>({
      client_id: clientId,
      grant_type: "refresh_token",
      refresh_token,
      resource,
      ...change,
    }).filter(
      (entry: readonly [string, string | undefined]): entry is readonly [string, string] =>
        entry[1] !== undefined,
    ),
  );
}

/** "ok" when the token endpoint answers tokens, "refused" when it answers `invalid_grant`, the error otherwise. */
function answerOf(
  payload: TokenRequestParams,
  received?: (tokens: TokenResponse) => void,
): Effect.Effect<string, Exclude<ExchangeError, TokenRequestRefused>, Browser> {
  return token(payload).pipe(
    Effect.map((tokens) => {
      received?.(tokens);

      return "ok";
    }),
    Effect.catchTag("TokenRequestRefused", ({ error }) => {
      if (error === "invalid_grant") return Effect.succeed("refused");

      return Effect.succeed(error);
    }),
  );
}

export {
  publicOrigin,
  resource,
  fetched,
  fetchesOf,
  serve,
  documentOf,
  anAiClient,
  silentReached,
  requestOf,
  aSignedInUser,
  Browser,
  client,
  as,
  check,
  listGrants,
  grantListed,
  withLimits,
  withApi,
  redirectUri,
  approve,
  onTheConsentPage,
  token,
  tokenRefusal,
  codeVerifier,
  approvedCode,
  permissionsOf,
  opens,
  tokensOfANewAiClient,
  refreshing,
  answerOf,
};

export type { CallError, CheckError, DecisionError, ExchangeError, DocumentFields, SignedInUser };
