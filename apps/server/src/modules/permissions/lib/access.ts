import { grantablePermissions } from "@quack/contracts/grants/grant";
import { Permission } from "@quack/contracts/permission";
import { Effect, Option } from "effect";
import type { HttpApiEndpoint } from "effect/http-api";

import { authorize } from "#/modules/permissions/lib/caller.ts";
import type { Caller } from "#/modules/permissions/lib/caller.ts";

/**
 * What an AI Client asks its User for to get `missing` too (RFC 6750 s3.1, step-up): what it `held` as well,
 * since approving sets the Grant to exactly what is approved. None when no Grant may hold `missing`.
 */
function stepUpScope(
  held: ReadonlySet<Permission>,
  missing: Permission,
): Option.Option<readonly Permission[]> {
  return grantablePermissions.some((grantable) => grantable === missing)
    ? Option.some(
        Permission.literals.filter((permission) => permission === missing || held.has(permission)),
      )
    : Option.none();
}

/** What a Grant's caller may do with an endpoint: call it, ask their User for `scope` first, or nothing. */
export type Access =
  | { readonly _tag: "Allowed" }
  | { readonly _tag: "StepUp"; readonly scope: readonly Permission[] }
  | { readonly _tag: "Refused" };

/** By the check of `callAs`: a Grant lacking the Permission steps up, unless no Grant may hold it. */
export function accessTo(
  endpoint: HttpApiEndpoint.Top,
  { permissions }: Caller,
): Effect.Effect<Access> {
  return Effect.match(authorize(endpoint, permissions), {
    onFailure: ({ permission }): Access =>
      Option.match(
        Option.flatMap(Option.fromNullishOr(permission), (missing) =>
          stepUpScope(permissions, missing),
        ),
        {
          onNone: () => ({ _tag: "Refused" }),
          onSome: (scope) => ({ _tag: "StepUp", scope }),
        },
      ),
    onSuccess: (): Access => ({ _tag: "Allowed" }),
  });
}
