import { assert, describe, it } from "@effect/vitest";
import { Email } from "@quack/contracts/identity/user";
import { Effect, Redacted } from "effect";

import { mailsTo, makeBrowser, testApi } from "#/modules/testing/index.ts";
import type { TestApi, WithTestApi } from "#/modules/testing/index.ts";

const password = Redacted.make("correct horse battery staple");

/** The email as typed, not normalized: the server must normalize it. */
function asTyped(email: string): Email {
  return Email.make(email);
}

function withConfig(env: Readonly<Record<string, string>>): TestApi {
  return testApi({ env: { PUBLIC_URL: "https://quack.test/ignored", ...env } });
}

const wrongPassword = Redacted.make("not the password of anyone");

function withLimits(env: Readonly<Record<string, string>> = {}): WithTestApi {
  return Effect.provide(withConfig(env));
}

const newPassword = Redacted.make("a brand new password, chosen");

it.layer(withConfig({ SIGN_UPS_PER_IP: "1000" }))("IdentityApi, Password Change", (test) => {
  test.effect("refuses a wrong current password, keeps the password, and mails nothing", () =>
    Effect.gen(function* refusesWrongCurrentPassword() {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("pw.wrong@example.com"));

      const error = yield* browser.changePassword(newPassword, wrongPassword).pipe(Effect.flip);

      assert.strictEqual(error._tag, "WrongPassword");
      yield* browser.signIn(asTyped("pw.wrong@example.com"));
      assert.lengthOf(yield* mailsTo("pw.wrong@example.com", 0), 0);
    }),
  );

  test.effect("sets the new password: the former one signs no one in", () =>
    Effect.gen(function* setsNewPasswordFormer() {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("pw.ada@example.com"));

      yield* browser.changePassword(newPassword);

      const former = yield* browser.signIn(asTyped("pw.ada@example.com")).pipe(Effect.flip);
      assert.strictEqual(former._tag, "InvalidCredentials");
      yield* browser.signIn(asTyped("pw.ada@example.com"), newPassword);
    }),
  );

  test.effect("ends the User's other Sessions, and keeps the one that made the change", () =>
    Effect.gen(function* endsUserSOther() {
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

  test.effect("mails the User the password-changed notice, linking to a Password Reset", () =>
    Effect.gen(function* mailsUserPasswordChanged() {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("pw.mail@example.com"));

      yield* browser.changePassword(newPassword);

      const [notice] = yield* mailsTo("pw.mail@example.com", 1);
      assert.match(notice?.subject ?? "", /password changed/u);
      assert.include(notice?.text ?? "", "https://quack.test/forgot-password");
    }),
  );

  test.effect("fails with Unauthenticated without a Session", () =>
    Effect.gen(function* failsUnauthenticatedWithoutSession() {
      const browser = yield* makeBrowser;

      const error = yield* browser.changePassword(newPassword).pipe(Effect.flip);

      assert.strictEqual(error._tag, "Unauthenticated");
    }),
  );
});

describe("the IdentityApi, Password Change limits", () => {
  it.effect(
    "refuses a Password Change past PASSWORD_CHANGE_FAILURES_PER_USER, the right password included",
    () =>
      Effect.gen(function* refusesPasswordChangePast() {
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

  it.effect("forgets the failures once the right password is given", () =>
    Effect.gen(function* forgetsFailuresOnceRight() {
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
