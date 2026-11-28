import type { TooManyAttempts, WrongPassword } from "@quack/contracts/identity/identity-errors";
import type { Password, UserId } from "@quack/contracts/identity/user";
import { Context, Effect, Layer, type Redacted } from "effect";

import { ServerConfig } from "#/config.ts";
import { proveCurrentPassword } from "#/modules/identity/application/current-password.ts";
import { Mailer } from "#/modules/mail/index.ts";
import { type AttemptCounter, makeAttemptLimiter, Sessions } from "#/modules/sessions/index.ts";
import { Transaction } from "#/modules/transaction/index.ts";
import { Users } from "#/modules/users/index.ts";

export class PasswordChanges extends Context.Service<
  PasswordChanges,
  {
    /**
     * Sets the new password once the current one is proven, ends every other Session of the User, keeping the one
     * of `session`, and mails them a notice.
     */
    change(
      userId: UserId,
      session: Redacted.Redacted<string>,
      currentPassword: Password,
      newPassword: Password,
    ): Effect.Effect<void, WrongPassword | TooManyAttempts>;
  }
>()("@quack/server/identity/PasswordChanges") {
  static readonly layer = Layer.effect(
    PasswordChanges,
    Effect.gen(function* () {
      const users = yield* Users;
      const sessions = yield* Sessions;
      const limiter = yield* makeAttemptLimiter;
      const mailer = yield* Mailer;
      const transaction = yield* Transaction;
      const publicOrigin = yield* ServerConfig.publicOrigin;

      return PasswordChanges.of({
        change: Effect.fn("PasswordChanges.change")(
          function* (userId, session, currentPassword, newPassword) {
            const failures: AttemptCounter = {
              limit: "passwordChangeFailuresPerUser",
              subject: userId,
            };

            // As a sign-in: counted as a failure before the password is checked, so attempts arriving at once
            // cannot all pass before the first one is counted.
            yield* limiter.take([failures]);

            const user = yield* proveCurrentPassword(users, userId, currentPassword);
            yield* limiter.reset(failures);

            // In one transaction: the old password never goes with the other Sessions left open.
            yield* transaction.run(
              Effect.gen(function* () {
                yield* users.changePassword(userId, newPassword);
                // Whoever holds a Session opened with the old password is shut out; the User's own device stays in.
                yield* sessions.endOthersOf(userId, session);
              }),
            );

            // Loaded on the first mail, not with the module: the seed and other scripts that load it
            // never send one, and run without the `.tsx` hook of `@quack/emails/register`.
            // The password has changed by now: a notice that cannot be rendered is logged, not answered as a failure.
            yield* Effect.promise(async () => {
              const { passwordChanged } = await import("@quack/emails/templates/password-changed");

              return passwordChanged({ resetUrl: new URL("/forgot-password", publicOrigin).href });
            }).pipe(
              Effect.flatMap((mail) => mailer.send({ to: user.email, ...mail })),
              Effect.catchCause((cause) =>
                Effect.logError("The password-changed notice could not be sent", cause),
              ),
            );
          },
        ),
      });
    }),
  );
}
