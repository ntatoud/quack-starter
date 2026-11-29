import { NodeRuntime } from "@effect/platform-node";
import { Effect } from "effect";

import { DatabaseConfig } from "#/config.ts";
import { notLocalDatabaseMessage, seedDatabase } from "#/database/seed.ts";

DatabaseConfig.pipe(Effect.flatMap(seedDatabase)).pipe(
  Effect.catchTag("NotLocalDatabase", (refused) => Effect.die(notLocalDatabaseMessage(refused))),
  NodeRuntime.runMain,
);
