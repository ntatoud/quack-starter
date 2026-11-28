import { Layer } from "effect";

import { EmailChangeHandlers } from "#/modules/email-change/lib/email-change-handlers.ts";
import { EmailChanges } from "#/modules/email-change/lib/email-changes.ts";

/** The pending email that `me` answers with, which sessions asks for. Requires `LinkTokens`. */
export { PendingEmailOfLinks } from "#/modules/email-change/lib/email-changes.ts";

/**
 * The Email Change endpoints: request, confirm, cancel. Requires `Users`, the `Authentication` middleware
 * (`SessionsModule`), `LinkTokens`, `Mailer` and `Transaction`.
 */
export const EmailChangeModule = EmailChangeHandlers.pipe(Layer.provide(EmailChanges.layer));
