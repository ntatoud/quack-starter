import { assert, describe, it } from "@effect/vitest";
import { ConfigProvider, Effect, Layer, Logger, Queue } from "effect";

import { Mailer, MailerSmtp } from "#/modules/mail/index.ts";

// Port 1 is reserved and nothing listens on it: the connection is refused at once.
const unreachableSmtp = ConfigProvider.layer(
  ConfigProvider.fromUnknown({
    MAIL_FROM: "Quack <no-reply@quack.dev>",
    SMTP_URL: "smtp://127.0.0.1:1",
  }),
);

describe("the MailerSmtp", () => {
  it.effect("logs a mail it could not send, and does not fail the caller", () =>
    Effect.gen(function* logsMailCouldNot() {
      const logged = yield* Queue.unbounded<Logger.Options<unknown>>();
      const capture = Logger.make((options) => Queue.offerUnsafe(logged, options));
      const smtp = MailerSmtp.pipe(Layer.provide(unreachableSmtp));
      const services = Layer.merge(smtp, Logger.layer([capture]));

      yield* Effect.gen(function* logMailFailure() {
        const mailer = yield* Mailer;

        const sent = yield* mailer
          .send({
            html: "<p>Hello Ada</p>",
            subject: "Welcome",
            text: "Hello Ada",
            to: "ada@quack.dev",
          })
          .pipe(Effect.exit);

        assert.strictEqual(sent._tag, "Success");
        const log = yield* Queue.take(logged);
        assert.strictEqual(log.logLevel, "Error");
      }).pipe(Effect.provide(services));
    }),
  );
});
