import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";

import { Mailer, MailerMemory, SentMails, sendTemplate } from "#/modules/mail/index.ts";

const rendered = { subject: "Hello", html: "<p>Hello</p>", text: "Hello" };

describe("sendTemplate()", () => {
  it.effect("sends the rendered template to its recipient", () =>
    Effect.gen(function* () {
      // A template renders after its module loads, a tick later.
      yield* sendTemplate(yield* Mailer, "ada@example.com", async () => {
        await Promise.resolve();

        return rendered;
      });

      assert.deepStrictEqual(yield* (yield* SentMails).all, [
        { to: "ada@example.com", ...rendered },
      ]);
    }).pipe(Effect.provide(MailerMemory)),
  );

  it.effect("sends nothing and does not fail the caller when the template cannot be rendered", () =>
    Effect.gen(function* () {
      yield* sendTemplate(
        yield* Mailer,
        "ada@example.com",
        async () => await Promise.reject(new Error("the template is broken")),
      );

      assert.deepStrictEqual(yield* (yield* SentMails).all, []);
    }).pipe(Effect.provide(MailerMemory)),
  );
});
