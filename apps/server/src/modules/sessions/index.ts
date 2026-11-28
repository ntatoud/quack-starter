import { Layer } from "effect";

import { AuthenticationMiddleware } from "#/modules/sessions/lib/authentication-middleware.ts";
import { SessionCookie } from "#/modules/sessions/lib/session-cookie.ts";
import { SessionsHandlers } from "#/modules/sessions/lib/sessions-handlers.ts";

export {
  type AttemptCounter,
  type ClientIp,
  makeAttemptLimiter,
} from "#/modules/sessions/lib/attempt-limits.ts";

export { authorize, callAs } from "#/modules/sessions/lib/authorize.ts";

export { clientIp } from "#/modules/sessions/lib/client-ip.ts";

export { McpCaller } from "#/modules/sessions/lib/mcp-caller.ts";

export { PendingEmail } from "#/modules/sessions/lib/pending-email.ts";

/** What the other modules ask of the Sessions: `Sessions.layer` requires `Users` and the database. */
export { Sessions } from "#/modules/sessions/lib/sessions.ts";

/**
 * The sessions endpoints of the `Api`, and the `Authentication` middleware every other endpoint sits behind.
 * Requires `Sessions.layer`, kept apart as other modules ask it too, and the `PendingEmail` that `me` answers with.
 */
export const SessionsModule = SessionsHandlers.pipe(
  Layer.provideMerge(AuthenticationMiddleware),
  Layer.provide(SessionCookie.layer),
);
