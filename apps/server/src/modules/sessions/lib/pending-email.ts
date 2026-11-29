import type { Email, UserId } from "@quack/contracts/identity/user";
import { Context } from "effect";
import type { Effect, Option } from "effect";

/**
 * The email a User asked to change to, whose link still works, which `me` answers with. Email Change provides it:
 * sessions asks, as it may depend on `users` alone.
 */
export class PendingEmail extends Context.Service<
  PendingEmail,
  { readonly of: (userId: UserId) => Effect.Effect<Option.Option<Email>> }
>()("@quack/server/sessions/PendingEmail") {}
