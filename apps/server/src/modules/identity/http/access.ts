import type { Permission } from "@quack/contracts/permission";
import { Effect, Option } from "effect";
import type { HttpApiEndpoint } from "effect/http-api";

import { stepUpScope } from "#/modules/identity/domain/grant.ts";
import { authorize } from "#/modules/sessions/index.ts";

/** What a Grant's caller may do with an endpoint: call it, ask their User for `scope` first, or nothing. */
export type Access =
  | { readonly _tag: "Allowed" }
  | { readonly _tag: "StepUp"; readonly scope: ReadonlyArray<Permission> }
  | { readonly _tag: "Refused" };

/** By the check of `authorize`: a Grant lacking the Permission steps up, unless no Grant may hold it. */
export const accessTo = (
  endpoint: HttpApiEndpoint.Top,
  permissions: ReadonlySet<Permission>,
): Effect.Effect<Access> =>
  Effect.match(authorize(endpoint, permissions), {
    onSuccess: (): Access => ({ _tag: "Allowed" }),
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
  });
