import { MCP_PATH } from "@quack/contracts/api";
import { GrantNotFound, PermissionNotGrantable } from "@quack/contracts/grants/grant-errors";
import { grantablePermissions } from "@quack/contracts/grants/grant";
import type { GrantId } from "@quack/contracts/grants/grant";
import { Unauthenticated } from "@quack/contracts/identity/identity-errors";
import type { TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import type { UserId } from "@quack/contracts/identity/user";
import { TokenRequestRefused } from "@quack/contracts/oauth/oauth-errors";
import type { TokenRequestParams, TokenResponse } from "@quack/contracts/oauth/token-request";
import type { Permission } from "@quack/contracts/permission";
import { Context, DateTime, Duration, Effect, Exit, Layer, Option, Redacted } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";

import { ServerConfig } from "#/config.ts";
import { sha256Hex } from "#/modules/ai-clients/lib/sha256-hex.ts";
import { authorizationCodeQueries } from "#/modules/ai-clients/lib/authorization-code-queries.ts";
import {
  accessTokenBytes,
  accessTokenLifetime,
  grantLifetime,
  lastUseResolution,
  refreshTokenBytes,
} from "#/modules/ai-clients/lib/grant.ts";
import type { AuthorizationCode } from "#/modules/ai-clients/lib/authorization-code.ts";
import type { Grant, TokenTerms } from "#/modules/ai-clients/lib/grant.ts";
import { grantQueries } from "#/modules/ai-clients/lib/grant-queries.ts";
import { makeAttemptLimiter } from "#/modules/sessions/index.ts";
import type { AttemptCounter, ClientIp } from "#/modules/sessions/index.ts";
import { grantCaller } from "#/modules/permissions/index.ts";
import type { Caller } from "#/modules/permissions/index.ts";
import { Users } from "#/modules/users/index.ts";

function refused(
  error: TokenRequestRefused["error"],
  error_description: string,
): TokenRequestRefused {
  return TokenRequestRefused.make({ error, error_description });
}

const invalidGrant = refused(
  "invalid_grant",
  "The code is unknown, spent, expired, or was not given for this request.",
);

const invalidRefreshToken = refused(
  "invalid_grant",
  "The refresh token is unknown, replaced, or its Grant is revoked or expired.",
);

/** What the AI Client trades for tokens, once the request says it (RFC 6749 s4.1.3 and s6). */
type TokenRequestSecrets =
  | { readonly _tag: "Code"; readonly code: string; readonly verifier: string }
  | { readonly _tag: "RefreshToken"; readonly refreshToken: string };

function secretsOf(
  params: TokenRequestParams,
): Effect.Effect<TokenRequestSecrets, TokenRequestRefused> {
  switch (params.grant_type) {
    case undefined: {
      return Effect.fail(refused("invalid_request", "grant_type is missing."));
    }

    case "authorization_code": {
      if (params.code === undefined || params.code_verifier === undefined) {
        return Effect.fail(refused("invalid_request", "code and code_verifier are required."));
      }

      return Effect.succeed({ _tag: "Code", code: params.code, verifier: params.code_verifier });
    }

    case "refresh_token": {
      if (params.refresh_token === undefined) {
        return Effect.fail(refused("invalid_request", "refresh_token is required."));
      }

      return Effect.succeed({ _tag: "RefreshToken", refreshToken: params.refresh_token });
    }

    default: {
      return Effect.fail(
        refused(
          "unsupported_grant_type",
          "Only authorization_code and refresh_token are supported.",
        ),
      );
    }
  }
}

// A guess at a code or a refresh token counts against the address, a malformed request does not. The token endpoint
// never answers `invalid_client`: an AI Client has no secret, and a wrong `client_id` is an `invalid_grant`.
function isCountedFailure(exit: Exit.Exit<unknown, TokenRequestRefused>): boolean {
  return Option.exists(Exit.findErrorOption(exit), ({ error }) => error === "invalid_grant");
}

/** The Permissions in every one of `sets`, in the order of the first. */
function held(
  first: readonly Permission[],
  ...others: readonly (readonly Permission[])[]
): Permission[] {
  return first.filter((permission) => others.every((set) => set.includes(permission)));
}

export class Grants extends Context.Service<
  Grants,
  {
    /**
     * Exchanges an authorization code for tokens of the Grant the User approved (RFC 6749 s4.1.3), or a
     * refresh token for new ones (s6), which extends the Grant. Refused with `TooManyAttempts` once the
     * address `ip` has failed too many.
     */
    readonly exchange: (
      params: TokenRequestParams,
      ip: ClientIp,
    ) => Effect.Effect<TokenResponse, TokenRequestRefused | TooManyAttempts>;
    /**
     * Who an access token acts for: the User of its active Grant, with the token's Permissions that the
     * Grant and the User's Role still give. Only a token whose audience is the MCP endpoint opens it.
     */
    readonly authenticate: (token: Redacted.Redacted) => Effect.Effect<Caller, Unauthenticated>;
    /** The User's Grants that have not expired, last used first. */
    readonly listOf: (userId: UserId) => Effect.Effect<readonly Grant[]>;
    /**
     * Sets the Permissions of the User's active Grant, fewer or more, as the User approves them in their settings:
     * its tokens hold them from their next use, and so do those of a refresh. Only the User who gave it may.
     */
    readonly changePermissions: (
      userId: UserId,
      grantId: GrantId,
      permissions: readonly Permission[],
    ) => Effect.Effect<Grant, GrantNotFound | PermissionNotGrantable>;
    /** Only the User who gave it may. */
    readonly revoke: (userId: UserId, grantId: GrantId) => Effect.Effect<void, GrantNotFound>;
  }
>()("@quack/server/ai-clients/Grants") {
  public static readonly layer = Layer.effect(
    Grants,
    Effect.gen(function* layer() {
      const codes = yield* authorizationCodeQueries;
      const grants = yield* grantQueries;
      const users = yield* Users;
      const limiter = yield* makeAttemptLimiter;
      const random = yield* SecureRandom.SecureRandom;
      const digest = yield* Digest.Digest;
      const mcpResource = `${yield* ServerConfig.publicOrigin}${MCP_PATH}`;

      // RFC 7636 s4.6: the challenge is the base64url of the verifier's SHA-256.
      function challengeOf(verifier: string): Effect.Effect<string> {
        return Effect.map(
          digest.digest(Digest.sha256, new TextEncoder().encode(verifier)),
          Base64Url.encode,
        );
      }

      /** The code of the request, once it was given for this request: spent either way. */
      function redeem(
        params: TokenRequestParams,
        { code, verifier }: Extract<TokenRequestSecrets, { _tag: "Code" }>,
      ): Effect.Effect<AuthorizationCode, TokenRequestRefused> {
        return Effect.gen(function* runRedeem() {
          // Taken before anything is checked: a code whose exchange fails is spent, so it cannot be tried again.
          const found = yield* codes.take(yield* sha256Hex(digest, code));

          if (Option.isNone(found)) return yield* Effect.fail(invalidGrant);
          const redeemed = found.value;

          if (
            DateTime.isGreaterThanOrEqualTo(yield* DateTime.now, redeemed.expiresAt) ||
            params.client_id !== redeemed.aiClientId ||
            params.redirect_uri !== redeemed.redirectUri ||
            (yield* challengeOf(verifier)) !== redeemed.codeChallenge
          ) {
            return yield* Effect.fail(invalidGrant);
          }

          if (params.resource !== redeemed.resource) {
            return yield* Effect.fail(
              refused("invalid_target", `resource must be ${redeemed.resource}.`),
            );
          }

          return redeemed;
        });
      }

      /** A new token, and its hash, the only part of it Quack keeps. */
      const newToken = Effect.fnUntraced(function* newToken(bytes: number) {
        const token = Base64Url.encode(yield* random.randomBytes(bytes));

        return { token, tokenHash: yield* sha256Hex(digest, token) };
      });

      /** New tokens of the Grant, as Quack keeps them and as the AI Client gets them. */
      const tokensOf = Effect.fnUntraced(function* tokensOf(grantId: GrantId, terms: TokenTerms) {
        const access = yield* newToken(accessTokenBytes);
        const refresh = yield* newToken(refreshTokenBytes);
        const now = yield* DateTime.now;

        return {
          accessToken: {
            grantId,
            tokenHash: access.tokenHash,
            ...terms,
            expiresAt: DateTime.addDuration(now, accessTokenLifetime),
          },
          refreshToken: { grantId, tokenHash: refresh.tokenHash, ...terms, replaced: false },
          response: {
            access_token: access.token,
            expires_in: Duration.toSeconds(accessTokenLifetime),
            refresh_token: refresh.token,
            scope: terms.permissions.join(" "),
            token_type: "Bearer" as const,
          },
        };
      });

      /**
       * The User of a Grant that has not expired, while they may sign in; otherwise the Grant is revoked.
       * Nothing sweeps the store: a Grant that expired, or whose User is no longer `active`, leaves it when
       * it is read, as their Session does.
       */
      const revokeUnlessLive = Effect.fnUntraced(function* revokeUnlessLive(grant: Grant) {
        const user = yield* users.find({ id: grant.userId });

        if (
          DateTime.isGreaterThanOrEqualTo(yield* DateTime.now, grant.expiresAt) ||
          Option.isNone(user)
        ) {
          yield* grants.revoke(grant.id);

          return Option.none();
        }

        return user;
      });

      const exchangeCode = Effect.fnUntraced(function* exchangeCode(
        params: TokenRequestParams,
        secrets: Extract<TokenRequestSecrets, { _tag: "Code" }>,
      ) {
        const code = yield* redeem(params, secrets);
        const grant = yield* grants.findOf(code.userId, code.aiClientId);

        if (Option.isNone(grant)) return yield* Effect.fail(invalidGrant);

        const tokens = yield* tokensOf(grant.value.id, {
          permissions: held(code.permissions, grant.value.permissions),
          resource: code.resource,
        });

        yield* grants.saveAccessToken(tokens.accessToken);
        yield* grants.saveRefreshToken(tokens.refreshToken);

        return tokens.response;
      });

      // Unlike a code, a refresh token is replaced only once the request is valid: an AI Client that sent a
      // wrong parameter may try again, where a replaced token would revoke its Grant.
      const refresh = Effect.fnUntraced(function* refresh(
        params: TokenRequestParams,
        token: string,
      ) {
        const tokenHash = yield* sha256Hex(digest, token);
        const found = yield* grants.findByRefreshToken(tokenHash);

        if (Option.isNone(found)) return yield* Effect.fail(invalidRefreshToken);
        const { grant, refreshToken } = found.value;

        // Two AI Clients hold it, one a thief, and Quack cannot tell which: neither keeps the Grant.
        if (refreshToken.replaced) {
          yield* grants.revoke(grant.id);

          return yield* Effect.fail(invalidRefreshToken);
        }

        if (
          Option.isNone(yield* revokeUnlessLive(grant)) ||
          params.client_id !== grant.aiClientId
        ) {
          return yield* Effect.fail(invalidRefreshToken);
        }

        if (params.resource !== undefined && params.resource !== refreshToken.resource) {
          return yield* Effect.fail(
            refused("invalid_target", `resource must be ${refreshToken.resource}.`),
          );
        }

        const tokens = yield* tokensOf(grant.id, {
          permissions: held(refreshToken.permissions, grant.permissions),
          resource: refreshToken.resource,
        });

        const rotated = yield* grants.rotateRefreshToken(tokenHash, {
          ...tokens,
          grantExpiresAt: DateTime.addDuration(yield* DateTime.now, grantLifetime),
        });

        // Replaced since it was read, by another request with the same token: a reuse as well.
        if (!rotated) {
          yield* grants.revoke(grant.id);

          return yield* Effect.fail(invalidRefreshToken);
        }

        return tokens.response;
      });

      function activeGrantsOf(userId: UserId): Effect.Effect<readonly Grant[]> {
        return Effect.gen(function* runActiveGrantsOf() {
          const now = yield* DateTime.now;

          return (yield* grants.listOf(userId)).filter((grant) =>
            DateTime.isLessThan(now, grant.expiresAt),
          );
        });
      }

      return Grants.of({
        authenticate: Effect.fn("Grants.authenticate")(function* authenticate(token) {
          const now = yield* DateTime.now;

          const found = yield* grants.findByAccessToken(
            yield* sha256Hex(digest, Redacted.value(token)),
          );

          if (Option.isNone(found)) return yield* Effect.fail(Unauthenticated.make({}));
          const { grant, accessToken } = found.value;

          if (
            accessToken.resource !== mcpResource ||
            DateTime.isGreaterThanOrEqualTo(now, accessToken.expiresAt)
          ) {
            return yield* Effect.fail(Unauthenticated.make({}));
          }

          const user = yield* revokeUnlessLive(grant);

          if (Option.isNone(user)) return yield* Effect.fail(Unauthenticated.make({}));

          if (
            grant.lastUsedAt === null ||
            DateTime.isGreaterThanOrEqualTo(
              now,
              DateTime.addDuration(grant.lastUsedAt, lastUseResolution),
            )
          ) {
            yield* grants.markUsed(grant.id, now);
          }

          return grantCaller(user.value, {
            grant: grant.permissions,
            token: accessToken.permissions,
          });
        }),
        changePermissions: Effect.fn("Grants.changePermissions")(
          function* changePermissions(userId, grantId, permissions) {
            const notGrantable = permissions.find(
              (permission) => !grantablePermissions.some((grantable) => grantable === permission),
            );

            if (notGrantable !== undefined) {
              return yield* Effect.fail(PermissionNotGrantable.make({ permission: notGrantable }));
            }

            const notFound = GrantNotFound.make({ id: grantId });

            if (!(yield* activeGrantsOf(userId)).some(({ id }) => id === grantId)) {
              return yield* Effect.fail(notFound);
            }

            // Revoked since it was read: not found either.
            return yield* Effect.fromOption(
              yield* grants.changePermissionsOf(
                userId,
                grantId,
                grantablePermissions.filter((permission) => permissions.includes(permission)),
              ),
              () => notFound,
            );
          },
        ),
        exchange: Effect.fn("Grants.exchange")(function* exchange(params, ip) {
          const failures: AttemptCounter = { limit: "tokenFailuresPerIp", subject: ip };
          // Counted as a failure before it is tried, in one step with the refusal, so concurrent guesses do not
          // all get through; given back unless it fails as one.
          yield* limiter.take([failures]);

          return yield* Effect.gen(function* runExchange() {
            const secrets = yield* secretsOf(params);

            if (secrets._tag === "Code") return yield* exchangeCode(params, secrets);

            return yield* refresh(params, secrets.refreshToken);
          }).pipe(
            Effect.onExit((exit) => {
              if (isCountedFailure(exit)) return Effect.void;

              return limiter.giveBack(failures);
            }),
          );
        }),
        listOf: Effect.fn("Grants.listOf")(function* listOf(userId) {
          return yield* activeGrantsOf(userId);
        }),
        revoke: Effect.fn("Grants.revoke")(function* revoke(userId, grantId) {
          // Another User's Grant is not found, so the API never tells it exists.
          if (!(yield* grants.revokeOf(userId, grantId))) {
            return yield* Effect.fail(GrantNotFound.make({ id: grantId }));
          }

          return yield* Effect.void;
        }),
      });
    }),
  );
}
