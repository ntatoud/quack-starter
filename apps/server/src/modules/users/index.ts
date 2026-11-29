import { NodeCrypto } from "@effect/platform-node";
import { Layer } from "effect";

import { Users } from "#/modules/users/lib/users.ts";

export { seedDevAccount, seedUsers } from "#/modules/users/lib/users-seed.ts";

/** What the other modules ask of the Users. */
export { Users } from "#/modules/users/lib/users.ts";

/** The Users, with the secure random that gives each new User its id. Requires the database. */
export const UsersLive = Users.layer.pipe(Layer.provide(NodeCrypto.layerSecureRandom));

/**
 * The Users endpoints of the `Api`. Requires `UsersLive`, kept apart: `Authentication`, which the endpoints sit
 * behind, asks `Users` too.
 */
export { UsersHandlers as UsersModule } from "#/modules/users/lib/users-handlers.ts";
