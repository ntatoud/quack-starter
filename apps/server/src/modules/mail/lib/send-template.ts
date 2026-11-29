import { Effect } from "effect";

import type { Mail, Mailer } from "#/modules/mail/lib/mailer.ts";

/**
 * Renders a template of `@quack/emails` and sends it to `to`. Like `Mailer.send`, it never fails: a template that
 * cannot be rendered is logged and the mail lost.
 *
 * `render` imports its template itself, so the template loads on the first mail, not with the module: the seed and
 * the other scripts that load a module never send one, and run without the `.tsx` hook of `@quack/emails/register`.
 */
export const sendTemplate = Effect.fn("sendTemplate")(function* sendTemplate(
  mailer: Mailer["Service"],
  to: string,
  render: () => Promise<Omit<Mail, "to">>,
) {
  yield* Effect.tryPromise(render).pipe(
    Effect.flatMap((mail) => mailer.send({ to, ...mail })),
    Effect.catchCause((cause) => Effect.logError("A mail could not be rendered", cause)),
  );
});
