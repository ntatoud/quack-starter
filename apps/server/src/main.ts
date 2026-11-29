import { NodeRuntime } from "@effect/platform-node";
import { Effect, Layer } from "effect";

import { Database, databaseUnreachableMessage } from "#/database/database.ts";
import { AiClientHttpClient } from "#/modules/ai-clients/index.ts";
import { MailerSmtp } from "#/modules/mail/index.ts";
import { ServerLayer } from "#/server.ts";

const server = Layer.launch(
  ServerLayer.pipe(Layer.provide([AiClientHttpClient, MailerSmtp]), Layer.provide(Database)),
);

NodeRuntime.runMain(
  server.pipe(
    Effect.catchTag("DatabaseUnreachable", (unreachable) =>
      Effect.die(databaseUnreachableMessage(unreachable)),
    ),
  ),
);
