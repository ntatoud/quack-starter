import { Schema } from "effect";
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

import { Grant, GrantId } from "#/grants/grant.ts";
import { GrantNotFound, PermissionNotGrantable } from "#/grants/grant-errors.ts";
import { Authentication } from "#/identity/authentication.ts";
import { Permission, RequiredPermission } from "#/permission.ts";

const GrantNotFoundMissing = GrantNotFound.pipe(HttpApiSchema.status(404));

const PermissionNotGrantableRefused = PermissionNotGrantable.pipe(HttpApiSchema.status(400));

const changePermissionsPayload = Schema.Struct({ permissions: Schema.NonEmptyArray(Permission) });

/** The Current User's own Grants: no McpTool, so no AI Client lists, changes, or revokes them. */
export class GrantsApi extends HttpApiGroup.make("grants")
  .add(
    /** Those still active: an expired Grant opens nothing, and its AI Client must ask again. */
    HttpApiEndpoint.get("list", "/", {
      success: Schema.Array(Grant),
    }).annotate(RequiredPermission, "none"),
    /**
     * Sets the Permissions of the Grant, fewer or more, as the User approves them here: its AI Client's tokens hold
     * them from its next call. Never none: revoking covers that.
     */
    HttpApiEndpoint.patch("changePermissions", "/:id", {
      error: [GrantNotFoundMissing, PermissionNotGrantableRefused],
      params: { id: GrantId },
      payload: changePermissionsPayload,
      success: Grant,
    }).annotate(RequiredPermission, "none"),
    /** Cuts the AI Client off at once: its tokens go with the Grant. */
    HttpApiEndpoint.delete("revoke", "/:id", {
      error: GrantNotFoundMissing,
      params: { id: GrantId },
      success: HttpApiSchema.NoContent,
    }).annotate(RequiredPermission, "none"),
  )
  .middleware(Authentication)
  .prefix("/grants") {}
