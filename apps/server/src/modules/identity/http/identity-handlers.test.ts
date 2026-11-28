import { assert, describe, effect, layer } from "@effect/vitest";
import type { Email } from "@quack/contracts/identity/user";
import { ConfigProvider, Duration, Effect, Layer, Redacted } from "effect";
import { HttpServer } from "effect/http";
import { TestClock } from "effect/testing";

import { PendingEmailOfLinks } from "#/modules/email-change/index.ts";
import { IdentityModule } from "#/modules/identity/index.ts";
import { LinkTokens } from "#/modules/link-tokens/index.ts";
import { MailerMemory } from "#/modules/mail/index.ts";
import { PasswordResetModule } from "#/modules/password-reset/index.ts";
import { Sessions, SessionsModule } from "#/modules/sessions/index.ts";
import {
  answerOf,
  mailedTokenOf,
  mailsTo,
  makeBrowser,
  setStatus,
  TestDatabase,
} from "#/modules/testing/index.ts";
import { TransactionPostgres } from "#/modules/transaction/index.ts";
import { Users } from "#/modules/users/index.ts";

const password = Redacted.make("correct horse battery staple");

/** The email as typed, not normalized: the server must normalize it. */
const asTyped = (email: string) => email as Email;

// The Password Reset endpoints too: the browser calls them.
const withConfig = (env: Record<string, string>) =>
  Layer.mergeAll(IdentityModule, PasswordResetModule).pipe(
    Layer.provideMerge(SessionsModule),
    Layer.provide(PendingEmailOfLinks),
    Layer.provideMerge(Sessions.layer),
    // Visible, to add Users of every Status and to read the mails sent.
    Layer.provideMerge([Users.layer, LinkTokens.layer, TransactionPostgres, MailerMemory]),
    Layer.provideMerge(HttpServer.layerServices),
    Layer.provideMerge(TestDatabase),
    Layer.provide(
      ConfigProvider.layer(
        ConfigProvider.fromUnknown({ PUBLIC_URL: "https://quack.test/ignored", ...env }),
      ),
    ),
  );

const wrongPassword = Redacted.make("not the password of anyone");

const withLimits = (env: Record<string, string> = {}) => Effect.provide(withConfig(env));

const newPassword = Redacted.make("a brand new password, chosen");

layer(withConfig({ SIGN_UPS_PER_IP: "1000" }))("IdentityApi, Password Change", (it) => {
  it.effect("refuses a wrong current password, keeps the password, and mails nothing", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("pw.wrong@example.com"));

      const error = yield* browser.changePassword(newPassword, wrongPassword).pipe(Effect.flip);

      assert.strictEqual(error._tag, "WrongPassword");
      yield* browser.signIn(asTyped("pw.wrong@example.com"));
      assert.lengthOf(yield* mailsTo("pw.wrong@example.com", 0), 0);
    }),
  );

  it.effect("sets the new password: the former one signs no one in", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("pw.ada@example.com"));

      yield* browser.changePassword(newPassword);

      const former = yield* browser.signIn(asTyped("pw.ada@example.com")).pipe(Effect.flip);
      assert.strictEqual(former._tag, "InvalidCredentials");
      yield* browser.signIn(asTyped("pw.ada@example.com"), newPassword);
    }),
  );

  it.effect("ends the User's other Sessions, and keeps the one that made the change", () =>
    Effect.gen(function* () {
      const laptop = yield* makeBrowser;
      const phone = yield* makeBrowser;
      const stranger = yield* makeBrowser;
      yield* laptop.signUp(asTyped("pw.sessions@example.com"));
      yield* phone.signIn(asTyped("pw.sessions@example.com"));
      yield* stranger.signUp(asTyped("pw.stranger@example.com"));

      yield* laptop.changePassword(newPassword);

      assert.strictEqual((yield* laptop.me).email, "pw.sessions@example.com");
      assert.strictEqual((yield* Effect.flip(phone.me))._tag, "Unauthenticated");
      assert.strictEqual((yield* stranger.me).email, "pw.stranger@example.com");
    }),
  );

  it.effect("mails the User the password-changed notice, linking to a Password Reset", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("pw.mail@example.com"));

      yield* browser.changePassword(newPassword);

      const [notice] = yield* mailsTo("pw.mail@example.com", 1);
      assert.match(notice?.subject ?? "", /password changed/);
      assert.include(notice?.text ?? "", "https://quack.test/forgot-password");
    }),
  );

  it.effect("fails with Unauthenticated without a Session", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;

      const error = yield* browser.changePassword(newPassword).pipe(Effect.flip);

      assert.strictEqual(error._tag, "Unauthenticated");
    }),
  );
});

describe("IdentityApi, Password Change limits", () => {
  effect(
    "refuses a Password Change past PASSWORD_CHANGE_FAILURES_PER_USER, the right password included",
    () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;
        yield* browser.signUp(asTyped("pw.limit@example.com"));
        yield* Effect.forEach(Array.from({ length: 2 }), () =>
          browser.changePassword(newPassword, wrongPassword).pipe(Effect.flip),
        );

        const error = yield* browser.changePassword(newPassword).pipe(Effect.flip);

        assert.strictEqual(error._tag, "TooManyAttempts");
        yield* browser.signIn(asTyped("pw.limit@example.com"));
      }).pipe(withLimits({ PASSWORD_CHANGE_FAILURES_PER_USER: "2" })),
  );

  effect("forgets the failures once the right password is given", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("pw.forgets@example.com"));
      yield* browser.changePassword(newPassword, wrongPassword).pipe(Effect.flip);
      yield* browser.changePassword(newPassword);

      const error = yield* browser.changePassword(password, wrongPassword).pipe(Effect.flip);

      assert.strictEqual(error._tag, "WrongPassword");
      yield* browser.changePassword(password, newPassword);
    }).pipe(withLimits({ PASSWORD_CHANGE_FAILURES_PER_USER: "2" })),
  );
});
