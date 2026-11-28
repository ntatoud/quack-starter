import { NodeRuntime } from "@effect/platform-node";
import { Layer } from "effect";

import { Database } from "#/database/database.ts";
import { AiClientHttpClient } from "#/modules/ai-clients/index.ts";
import { MailerSmtp } from "#/modules/mail/index.ts";
import { TransactionPostgres } from "#/modules/transaction/index.ts";
import { ServerLayer } from "#/server.ts";

Layer.launch(
  ServerLayer.pipe(
    Layer.provide([TransactionPostgres, AiClientHttpClient, MailerSmtp]),
    Layer.provide(Database),
  ),
).pipe(NodeRuntime.runMain);
