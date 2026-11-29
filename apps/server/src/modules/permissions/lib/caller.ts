import { CurrentUser } from "@quack/contracts/identity/current-user";
import { Forbidden } from "@quack/contracts/identity/identity-errors";
import type { User } from "@quack/contracts/identity/user";
import { RequiredPermission } from "@quack/contracts/permission";
import type { Permission } from "@quack/contracts/permission";
import { Context, Effect, Option } from "effect";
import type { HttpApiEndpoint } from "effect/http-api";

import { rolePermissions } from "#/modules/permissions/lib/role-permissions.ts";

/** Who makes a request: the Current User, with the Permissions of their Role or of their Grant. */
export interface Caller {
  readonly user: User;
  readonly permissions: ReadonlySet<Permission>;
}

/** The caller of a Session: the User, with every Permission of their Role. */
export function sessionCaller(user: User): Caller {
  return {
    permissions: rolePermissions(user.role),
    user,
  };
}

/**
 * The caller of an access token: the Grant's User, with the Permissions the token, the Grant, and the User's Role
 * all still give, in the order of the token's. A Permission removed from the Grant or the Role is gone at once.
 */
export function grantCaller(
  user: User,
  {
    grant,
    token,
  }: { readonly grant: readonly Permission[]; readonly token: readonly Permission[] },
): Caller {
  const ofRole = rolePermissions(user.role);

  return {
    permissions: new Set(
      token.filter((permission) => grant.includes(permission) && ofRole.has(permission)),
    ),
    user,
  };
}

/** Fails closed: an endpoint that declares no `RequiredPermission` is refused to every caller. */
export function authorize(
  endpoint: HttpApiEndpoint.Top,
  permissions: ReadonlySet<Permission>,
): Effect.Effect<void, Forbidden> {
  return Option.match(Context.getOption(endpoint.annotations, RequiredPermission), {
    onNone: () => Effect.fail(Forbidden.make({})),
    onSome: (permission) => {
      if (permission === "none" || permissions.has(permission)) return Effect.void;

      return Effect.fail(Forbidden.make({ permission }));
    },
  });
}

/** Runs the handler of `endpoint` with `caller` as the Current User, once they may call it. */
export function callAs<Success, Failure, Requirements>(
  handler: Effect.Effect<Success, Failure, Requirements>,
  endpoint: HttpApiEndpoint.Top,
  { user, permissions }: Caller,
): Effect.Effect<Success, Failure | Forbidden, Exclude<Requirements, CurrentUser>> {
  return authorize(endpoint, permissions).pipe(
    Effect.andThen(Effect.provideService(handler, CurrentUser, user)),
  );
}
