import type { TooManyAttempts, WrongPassword } from "@quack/contracts/identity/identity-errors";
import type { Password, UserId } from "@quack/contracts/identity/user";
import { Context, Effect, Layer } from "effect";
import type { Redacted } from "effect";
import { SqlClient } from "effect/sql";
import { isSqlError } from "effect/sql/SqlError";

import { ServerConfig } from "#/config.ts";
import { Mailer, sendTemplate } from "#/modules/mail/index.ts";
import { makeAttemptLimiter, Sessions } from "#/modules/sessions/index.ts";
import type { AttemptCounter } from "#/modules/sessions/index.ts";
import { Users } from "#/modules/users/index.ts";

export class PasswordChanges extends Context.Service<
  PasswordChanges,
  {
    /**
     * Sets the new password once the current one is proven, ends every other Session of the User, keeping the one
     * of `session`, and mails them a notice.
     */
    readonly change: (
      userId: UserId,
      session: Redacted.Redacted,
      passwords: { readonly currentPassword: Password; readonly newPassword: Password },
    ) => Effect.Effect<void, WrongPassword | TooManyAttempts>;
  }
>()("@quack/server/identity/PasswordChanges") {
  public static readonly layer = Layer.effect(
    PasswordChanges,
    Effect.gen(function* layer() {
      const users = yield* Users;
      const sessions = yield* Sessions;
      const limiter = yield* makeAttemptLimiter;
      const mailer = yield* Mailer;
      const sql = yield* SqlClient.SqlClient;
      const publicOrigin = yield* ServerConfig.publicOrigin;

      return PasswordChanges.of({
        change: Effect.fn("PasswordChanges.change")(function* change(
          userId,
          session,
          { currentPassword, newPassword },
        ) {
          const failures: AttemptCounter = {
            limit: "passwordChangeFailuresPerUser",
            subject: userId,
          };

          // As a sign-in: counted as a failure before the password is checked, so attempts arriving at once
          // cannot all pass before the first one is counted.
          yield* limiter.take([failures]);

          const user = yield* users.proveCurrentPassword(userId, currentPassword);
          yield* limiter.reset(failures);

          // In one transaction: the old password never goes with the other Sessions left open.
          yield* sql
            .withTransaction(
              Effect.gen(function* runChange() {
                yield* users.changePassword(userId, newPassword);
                // Whoever holds a Session opened with the old password is shut out; the User's own device stays in.
                yield* sessions.endOthersOf(userId, session);
              }),
            )
            .pipe(Effect.catchIf(isSqlError, Effect.die));

          yield* sendTemplate(mailer, user.email, async () => {
            const { passwordChanged } = await import("@quack/emails/templates/password-changed");

            return await passwordChanged({
              resetUrl: new URL("/forgot-password", publicOrigin).href,
            });
          });
        }),
      });
    }),
  );
}
