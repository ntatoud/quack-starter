import { ExpiredLink } from "@quack/contracts/identity/identity-errors";
import type { TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import type { Email, Password } from "@quack/contracts/identity/user";
import { Context, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { isSqlError } from "effect/sql/SqlError";

import { linkLifetime, LinkTokens } from "#/modules/link-tokens/index.ts";
import { Mailer, sendTemplate } from "#/modules/mail/index.ts";
import { makeAttemptLimiter, Sessions } from "#/modules/sessions/index.ts";
import type { ClientIp } from "#/modules/sessions/index.ts";
import { Users } from "#/modules/users/index.ts";

export class PasswordResets extends Context.Service<
  PasswordResets,
  {
    /** Succeeds whether a User has the email or not: only an `active` one gets the link. */
    readonly request: (email: Email, ip: ClientIp) => Effect.Effect<void, TooManyAttempts>;
    /** Sets the password and ends every Session of the User. Signs no one in. */
    readonly confirm: (token: string, password: Password) => Effect.Effect<void, ExpiredLink>;
  }
>()("@quack/server/password-reset/PasswordResets") {
  public static readonly layer = Layer.effect(
    PasswordResets,
    Effect.gen(function* layer() {
      const users = yield* Users;
      const sessions = yield* Sessions;
      const links = yield* LinkTokens;
      const limiter = yield* makeAttemptLimiter;
      const mailer = yield* Mailer;
      const sql = yield* SqlClient.SqlClient;
      // The fibers live as long as the server, not the request that asked for the link.
      const scope = yield* Effect.scope;

      const sendLink = Effect.fn("PasswordResets.sendLink")(function* sendLink(email: Email) {
        const found = yield* users.find({ email });

        if (Option.isNone(found)) return;

        const user = found.value;
        const url = yield* links.issue(user.id, { purpose: "password_reset" }, "/reset-password");

        yield* sendTemplate(mailer, user.email, async () => {
          const { passwordReset } = await import("@quack/emails/templates/password-reset");

          return await passwordReset({ lifetime: linkLifetime.password_reset, url });
        });
      });

      return PasswordResets.of({
        confirm: Effect.fn("PasswordResets.confirm")(function* confirm(token, password) {
          // In one transaction: a failure halfway never spends the link with the old password kept, nor
          // changes the password with the old Sessions open. A refused link stays spent: it ends committed.
          const changed = yield* sql
            .withTransaction(
              Effect.gen(function* changed() {
                const link = yield* links.redeem(token, "password_reset");

                if (Option.isNone(link)) return false;

                const user = yield* users.find({ id: link.value.userId });

                // A User suspended since they asked is refused as a stranger would be.
                if (Option.isNone(user)) return false;

                yield* users.changePassword(user.value.id, password);
                // Whoever knew the old password, or holds a Session opened with it, is shut out.
                yield* sessions.endAllOf(user.value.id);

                return true;
              }),
            )
            .pipe(Effect.catchIf(isSqlError, Effect.die));

          if (!changed) return yield* Effect.fail(ExpiredLink.make({}));

          return yield* Effect.void;
        }),
        request: Effect.fn("PasswordResets.request")(function* request(email, ip) {
          // Counted whether a User has the email or not, so the refusal says nothing of it either.
          yield* limiter.take([
            { limit: "passwordResetsPerEmail", subject: email },
            { limit: "passwordResetsPerIp", subject: ip },
          ]);

          // In the background: the answer would otherwise take longer for a User who gets the mail, and its
          // timing would tell who has an account.
          yield* sendLink(email).pipe(
            Effect.catchCause((cause) =>
              Effect.logError("A Password Reset link could not be sent", cause),
            ),
            Effect.forkIn(scope),
          );
        }),
      });
    }),
  );
}
