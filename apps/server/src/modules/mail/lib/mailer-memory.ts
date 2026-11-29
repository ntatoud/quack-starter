import { Context, Effect, Layer } from "effect";

import { Mailer } from "#/modules/mail/lib/mailer.ts";
import type { Mail } from "#/modules/mail/lib/mailer.ts";

export class SentMails extends Context.Service<
  SentMails,
  { readonly all: Effect.Effect<readonly Mail[]> }
>()("@quack/server/mail/SentMails") {}

export const MailerMemory = Layer.effectContext(
  Effect.sync(() => {
    const sent: Mail[] = [];

    const sentMails = SentMails.of({ all: Effect.sync(() => [...sent]) });

    return Context.make(
      Mailer,
      Mailer.of({
        send: (mail) =>
          Effect.sync(() => {
            sent.push(mail);
          }),
      }),
    ).pipe(Context.add(SentMails, sentMails));
  }),
);
