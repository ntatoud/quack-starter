import { NodeRuntime } from "@effect/platform-node";
import { Effect, Layer } from "effect";

import { Database, databaseUnreachableMessage } from "#/database/database.ts";
import { AiClientHttpClient } from "#/modules/ai-clients/index.ts";
import { MailerSmtp } from "#/modules/mail/index.ts";
import { ServerLayer } from "#/server.ts";

Layer.launch(
  ServerLayer.pipe(Layer.provide([AiClientHttpClient, MailerSmtp]), Layer.provide(Database)),
).pipe(
  Effect.catchTag("DatabaseUnreachable", (unreachable) =>
    Effect.die(databaseUnreachableMessage(unreachable)),
  ),
  NodeRuntime.runMain,
);
