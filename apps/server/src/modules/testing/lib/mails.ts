import { Effect } from "effect";

import { SentMails } from "#/modules/mail/index.ts";

const maxPolls = 100;

const realPause = Effect.promise(async () => {
  const { promise, resolve } = Promise.withResolvers<null>();
  setTimeout(() => {
    resolve(null);
  }, 10);

  return await promise;
});

/**
 * The mails sent to `email`, once there are `count` of them, or after a second: a request may answer before its
 * mail is sent, and the mail is rendered in real time, which the TestClock does not drive.
 */
export const mailsTo = Effect.fn("mailsTo")(function* mailsTo(email: string, count: number) {
  const sent = yield* SentMails;

  const sentTo = Effect.gen(function* readSent() {
    return (yield* sent.all).filter((mail) => mail.to === email);
  });

  const pauses: null[] = [];
  let mails = yield* sentTo;

  while (mails.length < count && pauses.length < maxPolls) {
    pauses.push(yield* realPause);
    mails = yield* sentTo;
  }

  return mails;
});

/** The token of the link to `pathname` of the web app in the `nth` mail sent to `email`. */
export const mailedTokenOf = Effect.fn("mailedTokenOf")(function* mailedTokenOf(
  email: string,
  pathname: "/reset-password" | "/confirm-email",
  nth: number,
) {
  const mails = yield* mailsTo(email, nth);

  const token = new RegExp(`${pathname}\\?token=([\\w-]+)`, "u").exec(
    mails.at(-1)?.text ?? "",
  )?.[1];

  return token ?? (yield* Effect.die(`no link to ${pathname} was mailed to ${email}`));
});
