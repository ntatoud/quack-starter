import { NodeCrypto } from "@effect/platform-node";
import { Layer } from "effect";

import { PasswordChanges } from "#/modules/identity/application/password-changes.ts";
import { IdentityHandlers } from "#/modules/identity/http/identity-handlers.ts";

/**
 * The Password Change endpoint. Requires `Users`, `Sessions`, and the `Authentication` middleware
 * (`SessionsModule`).
 */
export const IdentityModule = IdentityHandlers.pipe(
  Layer.provide(PasswordChanges.layer),
  Layer.provide([NodeCrypto.layerSecureRandom, NodeCrypto.layerDigest]),
);
