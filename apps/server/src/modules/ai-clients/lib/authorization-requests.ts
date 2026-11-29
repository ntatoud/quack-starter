import { grantablePermissions } from "@quack/contracts/grants/grant";
import type { AiClientId } from "@quack/contracts/grants/grant";
import type { TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import type { UserId } from "@quack/contracts/identity/user";
import { MCP_PATH } from "@quack/contracts/api";
import type {
  AuthorizationRequestParams,
  ConsentDetails,
} from "@quack/contracts/oauth/authorization-request";
import type { Permission } from "@quack/contracts/permission";
import { AuthorizationRequestRefused } from "@quack/contracts/oauth/oauth-errors";
import { Context, DateTime, Effect, Layer, Option } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";

import { ServerConfig } from "#/config.ts";
import { sha256Hex } from "#/modules/ai-clients/lib/sha256-hex.ts";
import { makeAiClientDocuments } from "#/modules/ai-clients/lib/ai-client-documents.ts";
import { aiClientUrlOf, checkAuthorizationRequest } from "#/modules/ai-clients/lib/ai-client.ts";
import type { ValidAuthorizationRequest } from "#/modules/ai-clients/lib/ai-client.ts";
import {
  authorizationCodeBytes,
  authorizationCodeLifetime,
} from "#/modules/ai-clients/lib/authorization-code.ts";
import { authorizationCodeQueries } from "#/modules/ai-clients/lib/authorization-code-queries.ts";
import { grantableOf, grantLifetime, remembersConsent } from "#/modules/ai-clients/lib/grant.ts";
import type { Grant } from "#/modules/ai-clients/lib/grant.ts";
import { grantQueries } from "#/modules/ai-clients/lib/grant-queries.ts";
import { makeAttemptLimiter } from "#/modules/sessions/index.ts";

export class AuthorizationRequests extends Context.Service<
  AuthorizationRequests,
  {
    readonly check: (
      params: AuthorizationRequestParams,
      userId: UserId,
    ) => Effect.Effect<typeof ConsentDetails.Type, AuthorizationRequestRefused | TooManyAttempts>;
    readonly approve: (
      params: AuthorizationRequestParams,
      chosen: readonly Permission[],
      userId: UserId,
    ) => Effect.Effect<string, AuthorizationRequestRefused>;
    readonly deny: (
      params: AuthorizationRequestParams,
    ) => Effect.Effect<string, AuthorizationRequestRefused>;
  }
>()("@quack/server/ai-clients/AuthorizationRequests") {
  public static readonly layer = Layer.effect(
    AuthorizationRequests,
    Effect.gen(function* layer() {
      const documents = yield* makeAiClientDocuments;
      const codes = yield* authorizationCodeQueries;
      const grants = yield* grantQueries;
      const limiter = yield* makeAttemptLimiter;
      const random = yield* SecureRandom.SecureRandom;
      const digest = yield* Digest.Digest;
      const issuer = yield* ServerConfig.publicOrigin;
      const rememberConsent = yield* ServerConfig.rememberConsent;

      const server = {
        allowLoopbackHttpDocuments: yield* ServerConfig.allowLoopbackHttpAiClients,
        issuer,
        mcpResource: `${issuer}${MCP_PATH}`,
      };

      /**
       * `beforeFetch` runs when the document is not in the cache, before Quack fetches it: only `check`
       * counts the fetches, since `approve` and `deny` follow a request `check` already counted.
       */
      const validate = Effect.fn("AuthorizationRequests.validate")(function* validate<
        Failure = never,
      >(
        params: AuthorizationRequestParams,
        beforeFetch: Effect.Effect<void, Failure> = Effect.void,
      ) {
        const url = yield* aiClientUrlOf(params.client_id, server);
        const cached = yield* documents.cached(url);

        const fetched = Effect.andThen(
          beforeFetch,
          documents.fetch(url).pipe(
            Effect.mapError(({ reason }) =>
              AuthorizationRequestRefused.make({
                error: "invalid_client",
                error_description: `Could not fetch the AI Client's document: ${reason}`,
              }),
            ),
          ),
        );

        const document = yield* Option.match(cached, {
          onNone: () => fetched,
          onSome: Effect.succeed,
        });

        return yield* checkAuthorizationRequest(params, {
          clientId: url,
          fetched: document,
          server,
        });
      });

      // RFC 9207: `iss` tells the AI Client which authorization server answers, against mix-up attacks.
      function redirectOf(
        request: ValidAuthorizationRequest,
        params: Readonly<Record<string, string>>,
      ): string {
        const url = new URL(request.redirectUri);

        for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);

        if (request.state !== undefined) url.searchParams.set("state", request.state);
        url.searchParams.set("iss", issuer);

        return url.href;
      }

      function activeGrantOf(
        userId: UserId,
        aiClientId: AiClientId,
      ): Effect.Effect<Option.Option<Grant>> {
        return Effect.gen(function* runActiveGrantOf() {
          const now = yield* DateTime.now;

          return (yield* grants.findOf(userId, aiClientId)).pipe(
            Option.filter((grant) => DateTime.isLessThan(now, grant.expiresAt)),
          );
        });
      }

      return AuthorizationRequests.of({
        approve: Effect.fn("AuthorizationRequests.approve")(
          function* approve(params, chosen, userId) {
            const request = yield* validate(params);

            const permissions = yield* Effect.fromOption(grantableOf(chosen), () =>
              AuthorizationRequestRefused.make({
                error: "invalid_scope",
                error_description: `The approval must name some of: ${grantablePermissions.join(" ")}`,
              }),
            );

            const code = Base64Url.encode(yield* random.randomBytes(authorizationCodeBytes));
            const now = yield* DateTime.now;

            yield* grants.save({
              aiClientId: request.aiClientId,
              aiClientName: request.aiClient.name,
              expiresAt: DateTime.addDuration(now, grantLifetime),
              permissions,
              redirectUri: request.redirectUri,
              resource: request.resource,
              userId,
            });

            yield* codes.save({
              aiClientId: request.aiClientId,
              aiClientName: request.aiClient.name,
              codeChallenge: request.codeChallenge,
              codeHash: yield* sha256Hex(digest, code),
              expiresAt: DateTime.addDuration(now, authorizationCodeLifetime),
              permissions,
              redirectUri: request.redirectUri,
              resource: request.resource,
              userId,
            });

            return redirectOf(request, { code });
          },
        ),
        check: Effect.fn("AuthorizationRequests.check")(function* check(params, userId) {
          const request = yield* validate(
            params,
            limiter.take([{ limit: "clientDocumentFetchesPerUser", subject: userId }]),
          );

          const grant = yield* activeGrantOf(userId, request.aiClientId);

          return {
            aiClient: request.aiClient,
            consentRemembered:
              rememberConsent && Option.exists(grant, (held) => remembersConsent(held, request)),
            grantablePermissions,
            grantedPermissions: Option.getOrNull(
              grant.pipe(Option.map((held) => held.permissions)),
            ),
            loopbackOnly: request.loopbackOnly,
            permissions: request.permissions,
            redirectHost: request.redirectHost,
          };
        }),
        deny: Effect.fn("AuthorizationRequests.deny")(function* deny(params) {
          return redirectOf(yield* validate(params), { error: "access_denied" });
        }),
      });
    }),
  );
}
