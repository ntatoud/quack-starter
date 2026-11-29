import { Layer } from "effect";

import { AiClientsModule } from "#/modules/ai-clients/index.ts";
import { EmailChangeModule, PendingEmailOfLinks } from "#/modules/email-change/index.ts";
import { IdentityModule } from "#/modules/identity/index.ts";
import { LinkTokens } from "#/modules/link-tokens/index.ts";
import { PasswordResetModule } from "#/modules/password-reset/index.ts";
import { Sessions, SessionsModule } from "#/modules/sessions/index.ts";
import { SystemModule } from "#/modules/system/index.ts";
import { TodosModule } from "#/modules/todos/index.ts";
import { UsersLive, UsersModule } from "#/modules/users/index.ts";

/**
 * The handlers of every endpoint of the `Api`, and the `Authentication` middleware that guards them. The order of the
 * Layers matters, so it is written here once: the server, the seed and the tests take it whole.
 * Requires the database, `ServerConfig`, a `Mailer`, and the `HttpClient` that fetches the documents of AI Clients.
 */
export const ApiHandlers = Layer.mergeAll(
  SystemModule,
  TodosModule,
  UsersModule,
  AiClientsModule,
  PasswordResetModule,
  IdentityModule,
  EmailChangeModule,
).pipe(
  Layer.provideMerge(SessionsModule),
  Layer.provide(PendingEmailOfLinks),
  Layer.provideMerge(Sessions.layer),
  Layer.provideMerge([UsersLive, LinkTokens.layer]),
);
