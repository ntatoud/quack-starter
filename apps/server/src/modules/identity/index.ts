import { NodeCrypto } from "@effect/platform-node";
import { Layer } from "effect";

import { EmailChanges, PendingEmailOfLinks } from "#/modules/identity/application/email-changes.ts";
import { PasswordChanges } from "#/modules/identity/application/password-changes.ts";
import { PasswordResets } from "#/modules/identity/application/password-resets.ts";
import { IdentityHandlers } from "#/modules/identity/http/identity-handlers.ts";

export { PendingEmailOfLinks };

/**
 * The Password Reset, Password Change and Email Change endpoints. Requires `Users`, `Sessions`, the
 * `Authentication` middleware (`SessionsModule`), and `LinkTokens`.
 */
export const IdentityModule = IdentityHandlers.pipe(
  Layer.provide([PasswordResets.layer, PasswordChanges.layer, EmailChanges.layer]),
  Layer.provide([NodeCrypto.layerSecureRandom, NodeCrypto.layerDigest]),
);
