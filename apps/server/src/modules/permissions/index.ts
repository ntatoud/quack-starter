/**
 * What a caller may do: the Permissions a Session or a Grant gives the Current User, and the check every endpoint
 * behind `Authentication` runs. Holds no credential: `sessions` and `ai-clients` find the User, this module says
 * what they may do.
 */
export { accessTo } from "#/modules/permissions/lib/access.ts";

export {
  type Caller,
  callAs,
  grantCaller,
  sessionCaller,
} from "#/modules/permissions/lib/caller.ts";

export { McpCaller } from "#/modules/permissions/lib/mcp-caller.ts";
