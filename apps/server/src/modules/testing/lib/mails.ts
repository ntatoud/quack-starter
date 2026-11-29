import { Effect } from "effect";

import { SentMails } from "#/modules/mail/index.ts";

const realPause = Effect.promise(
  () =>
    new Promise((resolve) => {
      setTimeout(resolve, 10);
    }),
);

/**
 * The mails sent to `email`, once there are `count` of them, or after a second: a request may answer before its
 * mail is sent, and the mail is rendered in real time, which the TestClock does not drive.
 */
export const mailsTo = Effect.fn("mailsTo")(function* (email: string, count: number) {
  const sent = yield* SentMails;

  for (let tries = 0; ; tries++) {
    const mails = (yield* sent.all).filter((mail) => mail.to === email);

    if (mails.length >= count || tries === 100) return mails;

    yield* realPause;
  }
});

/** The token of the link to `pathname` of the web app in the `nth` mail sent to `email`. */
export const mailedTokenOf = Effect.fn("mailedTokenOf")(function* (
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
