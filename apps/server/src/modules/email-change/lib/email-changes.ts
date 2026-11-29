import { EmailAlreadyTaken, ExpiredLink } from "@quack/contracts/identity/identity-errors";
import type { TooManyAttempts, WrongPassword } from "@quack/contracts/identity/identity-errors";
import type { Email, Password, UserId } from "@quack/contracts/identity/user";
import { Context, Effect, Layer, Option } from "effect";
import { SqlClient } from "effect/sql";
import { isSqlError } from "effect/sql/SqlError";

import { linkLifetime, LinkTokens } from "#/modules/link-tokens/index.ts";
import { Mailer, sendTemplate } from "#/modules/mail/index.ts";
import { makeAttemptLimiter, PendingEmail } from "#/modules/sessions/index.ts";
import { Users } from "#/modules/users/index.ts";

export class EmailChanges extends Context.Service<
  EmailChanges,
  {
    /**
     * Mails a link to `newEmail`, in place of the User's earlier one, and a notice to their current email. The
     * email stays the same until the link is opened.
     */
    readonly request: (
      userId: UserId,
      newEmail: Email,
      password: Password,
    ) => Effect.Effect<void, WrongPassword | EmailAlreadyTaken | TooManyAttempts>;
    readonly cancel: (userId: UserId) => Effect.Effect<void>;
    /** Makes the new email the User's. Their Sessions stay. */
    readonly confirm: (token: string) => Effect.Effect<void, ExpiredLink | EmailAlreadyTaken>;
  }
>()("@quack/server/email-change/EmailChanges") {
  public static readonly layer = Layer.effect(
    EmailChanges,
    Effect.gen(function* layer() {
      const users = yield* Users;
      const links = yield* LinkTokens;
      const limiter = yield* makeAttemptLimiter;
      const mailer = yield* Mailer;
      const sql = yield* SqlClient.SqlClient;

      return EmailChanges.of({
        cancel: Effect.fn("EmailChanges.cancel")((userId) => links.cancel(userId, "email_change")),
        confirm: Effect.fn("EmailChanges.confirm")(function* confirm(token) {
          // In one transaction, so the link is spent only with the email changed, or refused. A refused link stays
          // spent: it ends committed.
          const outcome = yield* sql
            .withTransaction(
              Effect.gen(function* outcome() {
                const link = yield* links.redeem(token, "email_change");

                if (Option.isNone(link) || link.value.newEmail === null) return "expired";

                const user = yield* users.find({ id: link.value.userId });

                // A User suspended since they asked is refused as a stranger would be.
                if (Option.isNone(user)) return "expired";

                return yield* users.changeEmail(user.value.id, link.value.newEmail).pipe(
                  Effect.as("changed" as const),
                  Effect.catchTag("EmailAlreadyTaken", () => Effect.succeed("taken" as const)),
                );
              }),
            )
            .pipe(Effect.catchIf(isSqlError, Effect.die));

          if (outcome === "expired") return yield* Effect.fail(ExpiredLink.make({}));

          if (outcome === "taken") return yield* Effect.fail(EmailAlreadyTaken.make({}));

          return yield* Effect.void;
        }),
        request: Effect.fn("EmailChanges.request")(function* request(userId, newEmail, password) {
          // Counted before the password is checked: it also bounds how many passwords a stolen Session can try.
          yield* limiter.take([{ limit: "emailChangesPerUser", subject: userId }]);

          const user = yield* users.proveCurrentPassword(userId, password);

          // The User's own email included: there would be nothing to change.
          if (yield* users.isEmailTaken(newEmail))
            return yield* Effect.fail(EmailAlreadyTaken.make({}));

          const url = yield* links.issue(
            userId,
            { newEmail, purpose: "email_change" },
            "/confirm-email",
          );

          yield* sendTemplate(mailer, newEmail, async () => {
            const { emailChangeConfirmation } =
              await import("@quack/emails/templates/email-change-confirmation");

            return await emailChangeConfirmation({ lifetime: linkLifetime.email_change, url });
          });

          return yield* sendTemplate(mailer, user.email, async () => {
            const { emailChangeNotice } =
              await import("@quack/emails/templates/email-change-notice");

            return await emailChangeNotice({ newEmail });
          });
        }),
      });
    }),
  );
}

/** The email of the User's Email Change whose link still works, for `me`. */
export const PendingEmailOfLinks = Layer.effect(
  PendingEmail,
  Effect.gen(function* PendingEmailOfLinks() {
    const links = yield* LinkTokens;

    return PendingEmail.of({
      of: Effect.fn("PendingEmail.of")(function* of(userId) {
        const link = yield* links.pending(userId, "email_change");

        return Option.flatMapNullishOr(link, (found) => found.newEmail);
      }),
    });
  }),
);
