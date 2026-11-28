import { Layer } from "effect";

import { PasswordResetHandlers } from "#/modules/password-reset/lib/password-reset-handlers.ts";
import { PasswordResets } from "#/modules/password-reset/lib/password-resets.ts";

/**
 * The Password Reset endpoints of the `Api`. Requires `Users`, `Sessions`, `LinkTokens`, `Mailer` and `Transaction`.
 */
export const PasswordResetModule = PasswordResetHandlers.pipe(Layer.provide(PasswordResets.layer));
