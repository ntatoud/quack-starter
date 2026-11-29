import { Schema } from "effect";

import { GrantId } from "#/grants/grant.ts";
import { Permission } from "#/permission.ts";

export const GrantNotFound = Schema.TaggedStruct("GrantNotFound", {
  id: GrantId,
});

export type GrantNotFound = typeof GrantNotFound.Type;

export function grantNotFoundMessage(error: GrantNotFound): string {
  return `No Grant has the id ${error.id}`;
}

/** A Grant holds only the Permissions of the contexts exposed to AI Clients. */
export const PermissionNotGrantable = Schema.TaggedStruct("PermissionNotGrantable", {
  permission: Permission,
});

export type PermissionNotGrantable = typeof PermissionNotGrantable.Type;

export function permissionNotGrantableMessage(error: PermissionNotGrantable): string {
  return `No Grant may hold ${error.permission}`;
}
