import type { UserId } from "@quack/contracts/identity/user";
import type { Permission } from "@quack/contracts/permission";
import { grantablePermissions } from "@quack/contracts/grants/grant";
import type { AiClientId, GrantId } from "@quack/contracts/grants/grant";
import { Duration, Option } from "effect";
import type { DateTime } from "effect";

import { redirectUriMatches } from "#/modules/ai-clients/lib/redirect-uri.ts";

/**
 * The Permissions `names` give a Grant, once each in the order of `grantablePermissions`. None when they name nothing,
 * or something no Grant may hold.
 */
export function grantableOf(names: Iterable<string>): Option.Option<readonly Permission[]> {
  const named = new Set(names);
  const grantable: ReadonlySet<string> = new Set(grantablePermissions);

  if (named.size === 0 || ![...named].every((name) => grantable.has(name))) return Option.none();

  return Option.some(grantablePermissions.filter((permission) => named.has(permission)));
}

/** What an AI Client asks for when nothing says what it needs: the least that lets it do anything. */
export const basicPermissions = ["todos:list"] as const;

/** What a Grant was given for: what a request must match for the User's consent to be remembered. */
export interface GrantTerms {
  readonly aiClientId: AiClientId;
  readonly resource: string;
  readonly redirectUri: string;
  readonly permissions: readonly Permission[];
}

/** The active Grant already holds all the request asks for: asking the User again would tell them nothing. */
export function remembersConsent(grant: GrantTerms, request: GrantTerms): boolean {
  return (
    grant.aiClientId === request.aiClientId &&
    grant.resource === request.resource &&
    redirectUriMatches(grant.redirectUri, request.redirectUri) &&
    request.permissions.every((permission) => grant.permissions.includes(permission))
  );
}

/** How long a Grant lasts from the last approval or refresh, as a Session lasts from its last use. */
export const grantLifetime = Duration.days(30);

/** Short, since an AI Client keeps it where Quack cannot see: a leaked one opens the Grant for an hour at most. */
export const accessTokenLifetime = Duration.hours(1);

/**
 * How precisely a Grant remembers its last use: a call within this of the last one recorded writes nothing, so an
 * AI Client calling tool after tool costs no write each time.
 */
export const lastUseResolution = Duration.minutes(1);

export const accessTokenBytes = 32;

export const refreshTokenBytes = 32;

export interface GrantDraft extends GrantTerms {
  readonly userId: UserId;
  /** What the AI Client said it was when the User last approved. */
  readonly aiClientName: string;
  readonly expiresAt: DateTime.Utc;
}

export interface Grant extends GrantDraft {
  readonly id: GrantId;
  /** When an access token of the Grant last opened `/api/mcp`, `null` until one does. */
  readonly lastUsedAt: DateTime.Utc | null;
}

/** What a token of a Grant opens, carried from the code it comes from to every token after. */
export interface TokenTerms {
  /** Its audience: the only resource that accepts it (RFC 8707). */
  readonly resource: string;
  /** Those of the code: approving more later gives an earlier code no more. */
  readonly permissions: readonly Permission[];
}

/** The token lives only with the AI Client: a leaked store opens no Grant. */
export interface AccessToken extends TokenTerms {
  /** SHA-256 of the token, in hex. */
  readonly tokenHash: string;
  readonly grantId: GrantId;
  readonly expiresAt: DateTime.Utc;
}

/**
 * What an AI Client trades for a new access token while its Grant lasts, replaced on every use. A
 * replaced one is kept, so the AI Client that presents it again shows it was stolen.
 */
export interface RefreshToken extends TokenTerms {
  /** SHA-256 of the token, in hex. */
  readonly tokenHash: string;
  readonly grantId: GrantId;
  readonly replaced: boolean;
}
