import { assert, describe, effect, layer } from "@effect/vitest";
import type { Email } from "@quack/contracts/identity/user";
import { ConfigProvider, Duration, Effect, Exit, Layer, Redacted } from "effect";
import { HttpServer } from "effect/http";
import { TestClock } from "effect/testing";

import { IdentityModule, PendingEmailOfLinks } from "#/modules/identity/index.ts";
import { LinkTokens } from "#/modules/link-tokens/index.ts";
import { emailChangeModelWalks } from "#/modules/identity/testing/email-change-model.ts";
import { MailerMemory } from "#/modules/mail/index.ts";
import { Sessions, SessionsModule } from "#/modules/sessions/index.ts";
import {
  answerOf,
  aUser,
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

const withConfig = (env: Record<string, string>) =>
  IdentityModule.pipe(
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

const refusal = (error: { readonly _tag: string; readonly retryAfter?: number } | undefined) => ({
  _tag: error?._tag,
  retryAfter: error?.retryAfter,
});

const newPassword = Redacted.make("a brand new password, chosen");

const resetTokenOf = (email: string, nth = 1) => mailedTokenOf(email, "/reset-password", nth);

const aUserWithStatus = (email: string, status: "invited" | "suspended") =>
  aUser({ email: asTyped(email), status });

layer(withConfig({ SIGN_UPS_PER_IP: "1000", PASSWORD_RESETS_PER_IP: "1000" }))(
  "IdentityApi, Password Reset",
  (it) => {
    it.effect(
      "answers an unknown email and a known one the same: 202, and mails only the User",
      () =>
        Effect.gen(function* () {
          const browser = yield* makeBrowser;
          yield* browser.signUp(asTyped("reset.ada@example.com"));

          const known = yield* browser.requestPasswordReset(asTyped("reset.ada@example.com"));
          const unknown = yield* browser.requestPasswordReset(asTyped("reset.nobody@example.com"));

          assert.strictEqual(known, 202);
          assert.strictEqual(unknown, 202);
          assert.lengthOf(yield* mailsTo("reset.ada@example.com", 1), 1);
          assert.lengthOf(yield* mailsTo("reset.nobody@example.com", 0), 0);
        }),
    );

    it.effect("mails a link to the web app's origin, never to the request's", () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;
        yield* browser.signUp(asTyped("reset.origin@example.com"));

        yield* browser.requestPasswordReset(asTyped(" Reset.Origin@Example.com "));

        const [mail] = yield* mailsTo("reset.origin@example.com", 1);
        assert.match(mail?.html ?? "", /https:\/\/quack\.test\/reset-password\?token=/);
        assert.match(mail?.text ?? "", /lasts 1 hour/);
      }),
    );

    it.effect("mails nothing to a suspended or an invited User, and answers the same", () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;
        yield* aUserWithStatus("reset.suspended@example.com", "suspended");
        yield* aUserWithStatus("reset.invited@example.com", "invited");
        yield* browser.signUp(asTyped("reset.active@example.com"));

        const suspended = yield* browser.requestPasswordReset(
          asTyped("reset.suspended@example.com"),
        );

        const invited = yield* browser.requestPasswordReset(asTyped("reset.invited@example.com"));
        // Asked last: once its mail is sent, the requests before it are done.
        yield* browser.requestPasswordReset(asTyped("reset.active@example.com"));
        yield* mailsTo("reset.active@example.com", 1);

        assert.deepStrictEqual([suspended, invited], [202, 202]);
        assert.lengthOf(yield* mailsTo("reset.suspended@example.com", 0), 0);
        assert.lengthOf(yield* mailsTo("reset.invited@example.com", 0), 0);
      }),
    );

    it.effect(
      "sets the new password: the User signs in with it, and no longer with the old one",
      () =>
        Effect.gen(function* () {
          const browser = yield* makeBrowser;
          yield* browser.signUp(asTyped("reset.grace@example.com"));
          yield* browser.requestPasswordReset(asTyped("reset.grace@example.com"));

          yield* browser.confirmPasswordReset(
            yield* resetTokenOf("reset.grace@example.com"),
            newPassword,
          );

          const old = yield* browser.signIn(asTyped("reset.grace@example.com")).pipe(Effect.flip);
          assert.strictEqual(old._tag, "InvalidCredentials");
          const { user } = yield* browser.signIn(asTyped("reset.grace@example.com"), newPassword);
          assert.strictEqual(user.email, "reset.grace@example.com");
        }),
    );

    it.effect("ends every Session of the User, and opens none", () =>
      Effect.gen(function* () {
        const laptop = yield* makeBrowser;
        const phone = yield* makeBrowser;
        const stranger = yield* makeBrowser;
        yield* laptop.signUp(asTyped("reset.hedy@example.com"));
        yield* phone.signIn(asTyped("reset.hedy@example.com"));
        yield* stranger.signUp(asTyped("reset.stranger@example.com"));
        yield* stranger.requestPasswordReset(asTyped("reset.hedy@example.com"));

        yield* stranger.confirmPasswordReset(
          yield* resetTokenOf("reset.hedy@example.com"),
          newPassword,
        );

        assert.strictEqual((yield* Effect.flip(laptop.me))._tag, "Unauthenticated");
        assert.strictEqual((yield* Effect.flip(phone.me))._tag, "Unauthenticated");
        assert.strictEqual((yield* stranger.me).email, "reset.stranger@example.com");
      }),
    );

    it.effect("uses a link once: a second confirm fails with ExpiredLink", () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;
        yield* browser.signUp(asTyped("reset.once@example.com"));
        yield* browser.requestPasswordReset(asTyped("reset.once@example.com"));
        const token = yield* resetTokenOf("reset.once@example.com");

        yield* browser.confirmPasswordReset(token, newPassword);
        const again = yield* browser.confirmPasswordReset(token, password).pipe(Effect.flip);

        assert.strictEqual(again._tag, "ExpiredLink");
        yield* browser.signIn(asTyped("reset.once@example.com"), newPassword);
      }),
    );

    it.effect("uses a link once, even by two confirms at once", () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;
        yield* browser.signUp(asTyped("reset.race@example.com"));
        yield* browser.requestPasswordReset(asTyped("reset.race@example.com"));
        const token = yield* resetTokenOf("reset.race@example.com");

        const confirms = yield* Effect.all(
          [newPassword, password].map((chosen) =>
            Effect.exit(browser.confirmPasswordReset(token, chosen)),
          ),
          { concurrency: "unbounded" },
        );

        assert.lengthOf(confirms.filter(Exit.isSuccess), 1);
      }),
    );

    it.effect("leaves one working link when the User asks twice at once", () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;
        yield* browser.signUp(asTyped("reset.asked.twice@example.com"));

        yield* Effect.all(
          [1, 2].map(() => browser.requestPasswordReset(asTyped("reset.asked.twice@example.com"))),
          { concurrency: "unbounded" },
        );

        const tokens = (yield* mailsTo("reset.asked.twice@example.com", 2)).map(
          (mail) => /\/reset-password\?token=([\w-]+)/.exec(mail.text)?.[1] ?? "",
        );

        const confirms = yield* Effect.forEach(tokens, (token) =>
          Effect.exit(browser.confirmPasswordReset(token, newPassword)),
        );

        assert.lengthOf(tokens, 2);
        assert.lengthOf(confirms.filter(Exit.isSuccess), 1);
      }),
    );

    it.effect("refuses a link after 1 hour, and takes it one second before", () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;
        yield* browser.signUp(asTyped("reset.late@example.com"));
        yield* browser.signUp(asTyped("reset.early@example.com"));
        yield* browser.requestPasswordReset(asTyped("reset.late@example.com"));
        yield* browser.requestPasswordReset(asTyped("reset.early@example.com"));

        const early = yield* resetTokenOf("reset.early@example.com");
        const lateToken = yield* resetTokenOf("reset.late@example.com");

        yield* TestClock.adjust(Duration.subtract(Duration.hours(1), Duration.seconds(1)));
        yield* browser.confirmPasswordReset(early, newPassword);
        yield* TestClock.adjust("1 second");

        const late = yield* browser.confirmPasswordReset(lateToken, newPassword).pipe(Effect.flip);

        assert.strictEqual(late._tag, "ExpiredLink");
        yield* browser.signIn(asTyped("reset.late@example.com"));
      }),
    );

    it.effect("invalidates the earlier links of the User when they ask again", () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;
        yield* browser.signUp(asTyped("reset.twice@example.com"));
        yield* browser.requestPasswordReset(asTyped("reset.twice@example.com"));
        const first = yield* resetTokenOf("reset.twice@example.com");

        yield* browser.requestPasswordReset(asTyped("reset.twice@example.com"));
        const second = yield* resetTokenOf("reset.twice@example.com", 2);

        assert.notStrictEqual(first, second);
        const refused = yield* browser.confirmPasswordReset(first, newPassword).pipe(Effect.flip);
        assert.strictEqual(refused._tag, "ExpiredLink");
        yield* browser.confirmPasswordReset(second, newPassword);
      }),
    );

    it.effect("fails with ExpiredLink for a token it never gave", () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;

        const error = yield* browser
          .confirmPasswordReset("not-a-token", newPassword)
          .pipe(Effect.flip);

        assert.strictEqual(error._tag, "ExpiredLink");
      }),
    );

    it.effect("fails with ExpiredLink for a User suspended after asking", () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;
        const { user } = yield* browser.signUp(asTyped("reset.later.suspended@example.com"));
        yield* browser.requestPasswordReset(asTyped("reset.later.suspended@example.com"));
        const token = yield* resetTokenOf("reset.later.suspended@example.com");
        yield* setStatus(user.id, "suspended");

        const error = yield* browser.confirmPasswordReset(token, newPassword).pipe(Effect.flip);

        assert.strictEqual(error._tag, "ExpiredLink");
      }),
    );
  },
);

const emailChangeTokenOf = (email: string, nth = 1) => mailedTokenOf(email, "/confirm-email", nth);

layer(withConfig({ SIGN_UPS_PER_IP: "1000" }))("IdentityApi, Email Change", (it) => {
  it.effect("refuses a wrong current password, and mails nothing", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("change.wrong@example.com"));

      const error = yield* browser
        .requestEmailChange(asTyped("change.wrong.new@example.com"), newPassword)
        .pipe(Effect.flip);

      assert.strictEqual(error._tag, "WrongPassword");
      assert.isNull(yield* browser.pendingEmail);
      assert.lengthOf(yield* mailsTo("change.wrong.new@example.com", 0), 0);
      assert.lengthOf(yield* mailsTo("change.wrong@example.com", 0), 0);
    }),
  );

  // `Authentication` reads the User before the request does: a suspended User asks for nothing.
  it.effect(
    "refuses the Email Change of a User suspended since they signed in, and mails nothing",
    () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;
        const { user } = yield* browser.signUp(asTyped("change.suspended@example.com"));
        yield* setStatus(user.id, "suspended");

        const error = yield* browser
          .requestEmailChange(asTyped("change.suspended.new@example.com"))
          .pipe(Effect.flip);

        assert.strictEqual(error._tag, "Unauthenticated");
        assert.lengthOf(yield* mailsTo("change.suspended.new@example.com", 0), 0);
        assert.lengthOf(yield* mailsTo("change.suspended@example.com", 0), 0);
      }),
  );

  it.effect("keeps the email until the link is opened, then changes it", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("change.ada@example.com"));

      yield* browser.requestEmailChange(asTyped(" Change.Ada.New@Example.com "));

      assert.strictEqual((yield* browser.me).email, "change.ada@example.com");
      assert.strictEqual(yield* browser.pendingEmail, "change.ada.new@example.com");
      yield* browser.signIn(asTyped("change.ada@example.com"));

      yield* browser.confirmEmailChange(yield* emailChangeTokenOf("change.ada.new@example.com"));

      assert.strictEqual((yield* browser.me).email, "change.ada.new@example.com");
      assert.isNull(yield* browser.pendingEmail);
      yield* browser.signIn(asTyped("change.ada.new@example.com"));
      const old = yield* browser.signIn(asTyped("change.ada@example.com")).pipe(Effect.flip);
      assert.strictEqual(old._tag, "InvalidCredentials");
    }),
  );

  it.effect("mails the link to the new email, and a notice to the old one", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("change.mails@example.com"));

      yield* browser.requestEmailChange(asTyped("change.mails.new@example.com"));

      const [confirmation] = yield* mailsTo("change.mails.new@example.com", 1);
      const [notice] = yield* mailsTo("change.mails@example.com", 1);
      assert.match(confirmation?.html ?? "", /https:\/\/quack\.test\/confirm-email\?token=/);
      assert.match(confirmation?.text ?? "", /lasts 24 hours/);
      assert.notMatch(notice?.text ?? "", /confirm-email/);
      assert.match(notice?.text ?? "", /c\*\*\*@example\.com/);
    }),
  );

  it.effect("keeps every Session of the User open", () =>
    Effect.gen(function* () {
      const laptop = yield* makeBrowser;
      const phone = yield* makeBrowser;
      const elsewhere = yield* makeBrowser;
      yield* laptop.signUp(asTyped("change.sessions@example.com"));
      yield* phone.signIn(asTyped("change.sessions@example.com"));
      yield* laptop.requestEmailChange(asTyped("change.sessions.new@example.com"));

      // A device with no Session confirms: the token is the proof.
      yield* elsewhere.confirmEmailChange(
        yield* emailChangeTokenOf("change.sessions.new@example.com"),
      );

      assert.strictEqual((yield* laptop.me).email, "change.sessions.new@example.com");
      assert.strictEqual((yield* phone.me).email, "change.sessions.new@example.com");
      assert.strictEqual((yield* Effect.flip(elsewhere.me))._tag, "Unauthenticated");
    }),
  );

  it.effect("uses a link once: a second confirm fails with ExpiredLink", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("change.once@example.com"));
      yield* browser.requestEmailChange(asTyped("change.once.new@example.com"));
      const token = yield* emailChangeTokenOf("change.once.new@example.com");

      yield* browser.confirmEmailChange(token);
      const again = yield* browser.confirmEmailChange(token).pipe(Effect.flip);

      assert.strictEqual(again._tag, "ExpiredLink");
    }),
  );

  it.effect("refuses a link after 24 hours, and takes it one second before", () =>
    Effect.gen(function* () {
      const early = yield* makeBrowser;
      const late = yield* makeBrowser;
      yield* early.signUp(asTyped("change.early@example.com"));
      yield* late.signUp(asTyped("change.late@example.com"));
      yield* early.requestEmailChange(asTyped("change.early.new@example.com"));
      yield* late.requestEmailChange(asTyped("change.late.new@example.com"));

      yield* TestClock.adjust(Duration.subtract(Duration.hours(24), Duration.seconds(1)));
      yield* early.confirmEmailChange(yield* emailChangeTokenOf("change.early.new@example.com"));
      yield* TestClock.adjust("1 second");

      assert.isNull(yield* late.pendingEmail);

      const error = yield* late
        .confirmEmailChange(yield* emailChangeTokenOf("change.late.new@example.com"))
        .pipe(Effect.flip);

      assert.strictEqual(error._tag, "ExpiredLink");
      assert.strictEqual((yield* late.me).email, "change.late@example.com");
    }),
  );

  it.effect("invalidates the earlier link when the User asks again", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("change.twice@example.com"));
      yield* browser.requestEmailChange(asTyped("change.twice.first@example.com"));
      const first = yield* emailChangeTokenOf("change.twice.first@example.com");

      yield* browser.requestEmailChange(asTyped("change.twice.second@example.com"));

      assert.strictEqual(yield* browser.pendingEmail, "change.twice.second@example.com");
      const refused = yield* browser.confirmEmailChange(first).pipe(Effect.flip);
      assert.strictEqual(refused._tag, "ExpiredLink");
      yield* browser.confirmEmailChange(
        yield* emailChangeTokenOf("change.twice.second@example.com"),
      );
      assert.strictEqual((yield* browser.me).email, "change.twice.second@example.com");
    }),
  );

  it.effect("cancels: the link stops working, and no email is pending", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("change.cancel@example.com"));
      yield* browser.requestEmailChange(asTyped("change.cancel.new@example.com"));

      yield* browser.cancelEmailChange;

      assert.isNull(yield* browser.pendingEmail);

      const error = yield* browser
        .confirmEmailChange(yield* emailChangeTokenOf("change.cancel.new@example.com"))
        .pipe(Effect.flip);

      assert.strictEqual(error._tag, "ExpiredLink");
      assert.strictEqual((yield* browser.me).email, "change.cancel@example.com");
    }),
  );

  it.effect("refuses an email another User has, or the User's own, when asked", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* (yield* makeBrowser).signUp(asTyped("change.taken.other@example.com"));
      yield* browser.signUp(asTyped("change.taken@example.com"));

      const other = yield* browser
        .requestEmailChange(asTyped("change.taken.other@example.com"))
        .pipe(Effect.flip);

      const own = yield* browser
        .requestEmailChange(asTyped("change.taken@example.com"))
        .pipe(Effect.flip);

      assert.deepStrictEqual([other._tag, own._tag], ["EmailAlreadyTaken", "EmailAlreadyTaken"]);
    }),
  );

  it.effect("fails the confirm when another User has taken the new email meanwhile", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("change.race@example.com"));
      yield* browser.requestEmailChange(asTyped("change.race.new@example.com"));
      const token = yield* emailChangeTokenOf("change.race.new@example.com");
      yield* (yield* makeBrowser).signUp(asTyped("change.race.new@example.com"));

      const error = yield* browser.confirmEmailChange(token).pipe(Effect.flip);

      assert.strictEqual(error._tag, "EmailAlreadyTaken");
      assert.strictEqual((yield* browser.me).email, "change.race@example.com");
      const again = yield* browser.confirmEmailChange(token).pipe(Effect.flip);
      assert.strictEqual(again._tag, "ExpiredLink");
    }),
  );

  it.effect("fails with ExpiredLink for a token it never gave, or one of a Password Reset", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("change.reset.link@example.com"));
      yield* browser.requestPasswordReset(asTyped("change.reset.link@example.com"));

      const unknown = yield* browser.confirmEmailChange("not-a-token").pipe(Effect.flip);

      const reset = yield* browser
        .confirmEmailChange(yield* resetTokenOf("change.reset.link@example.com"))
        .pipe(Effect.flip);

      assert.deepStrictEqual([unknown._tag, reset._tag], ["ExpiredLink", "ExpiredLink"]);
    }),
  );

  it.effect(
    "fails requestEmailChange and cancelEmailChange with Unauthenticated without a Session",
    () =>
      Effect.gen(function* () {
        const browser = yield* makeBrowser;

        const request = yield* browser
          .requestEmailChange(asTyped("change.nobody@example.com"))
          .pipe(Effect.flip);

        const cancel = yield* browser.cancelEmailChange.pipe(Effect.flip);

        assert.deepStrictEqual([request._tag, cancel._tag], ["Unauthenticated", "Unauthenticated"]);
      }),
  );
});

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

describe("IdentityApi, Email Change limits", () => {
  effect("refuses an Email Change past EMAIL_CHANGES_PER_USER, wrong passwords included", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("change.limit@example.com"));
      yield* browser
        .requestEmailChange(asTyped("change.limit.new@example.com"), newPassword)
        .pipe(Effect.flip);
      yield* browser.requestEmailChange(asTyped("change.limit.new@example.com"));

      const error = yield* browser
        .requestEmailChange(asTyped("change.limit.new@example.com"))
        .pipe(Effect.flip);

      assert.strictEqual(error._tag, "TooManyAttempts");
    }).pipe(withLimits({ EMAIL_CHANGES_PER_USER: "2" })),
  );
});

describe("IdentityApi, Password Reset limits", () => {
  effect("refuses a request past the limit on the email, known or not: TooManyAttempts", () =>
    Effect.gen(function* () {
      const browser = yield* makeBrowser;
      yield* browser.signUp(asTyped("limit.ada@example.com"));

      const known = yield* Effect.forEach(Array.from({ length: 3 }), () =>
        browser.requestPasswordReset(asTyped("limit.ada@example.com")),
      );

      const unknown = yield* Effect.forEach(Array.from({ length: 3 }), () =>
        browser.requestPasswordReset(asTyped("limit.nobody@example.com")),
      );

      const refusedKnown = yield* browser
        .requestPasswordReset(asTyped("limit.ada@example.com"))
        .pipe(Effect.flip);

      const refusedUnknown = yield* browser
        .requestPasswordReset(asTyped("limit.nobody@example.com"))
        .pipe(Effect.flip);

      assert.deepStrictEqual([...known, ...unknown], [202, 202, 202, 202, 202, 202]);
      assert.deepStrictEqual(refusal(refusedKnown), refusal(refusedUnknown));
      assert.strictEqual(refusedKnown._tag, "TooManyAttempts");
      assert.lengthOf(yield* mailsTo("limit.ada@example.com", 3), 3);
    }).pipe(withLimits({ PASSWORD_RESETS_PER_EMAIL: "3" })),
  );
});

const modelLimits = {
  SIGN_UPS_PER_IP: "1000",
  SIGN_IN_FAILURES_PER_EMAIL: "1000",
  SIGN_IN_FAILURES_PER_IP: "1000",
  PASSWORD_RESETS_PER_EMAIL: "1000",
  PASSWORD_RESETS_PER_IP: "1000",
  EMAIL_CHANGES_PER_USER: "1000",
};

layer(withConfig(modelLimits))("IdentityApi, an Email Change against its model", (it) => {
  it.effect(
    "answers every transition of the model as the model does",
    () =>
      Effect.gen(function* () {
        for (const [index, walk] of emailChangeModelWalks.entries()) {
          const browser = yield* makeBrowser;
          const otherEmail = asTyped(`model.change.${index}.other@example.com`);
          yield* (yield* makeBrowser).signUp(otherEmail);

          let emails: ReadonlyArray<Email> = [asTyped(`model.change.${index}@example.com`)];
          yield* browser.signUp(emails[0] ?? otherEmail);

          let newEmails: ReadonlyArray<Email> = [];
          let links: ReadonlyArray<string> = [];
          const taken: Array<string> = [];

          const request = Effect.gen(function* () {
            const newEmail = asTyped(`model.change.${index}.new.${newEmails.length}@example.com`);
            yield* browser.requestEmailChange(newEmail);
            newEmails = [...newEmails, newEmail];
            links = [...links, yield* emailChangeTokenOf(newEmail)];
          });

          const confirm = Effect.gen(function* () {
            yield* browser.confirmEmailChange(links.at(-1) ?? "");
            emails = [...emails, newEmails.at(-1) ?? otherEmail];
          });

          const steps = {
            request: () => answerOf(request),
            requestWithWrongPassword: () =>
              answerOf(
                browser.requestEmailChange(
                  asTyped(`model.change.${index}.refused@example.com`),
                  wrongPassword,
                ),
              ),
            requestTakenEmail: () => answerOf(browser.requestEmailChange(otherEmail)),
            cancel: () => answerOf(browser.cancelEmailChange),
            confirm: () => answerOf(confirm),
            confirmReplacedLink: () => answerOf(browser.confirmEmailChange(links.at(-2) ?? "")),
            takeNewEmail: () =>
              answerOf(
                Effect.flatMap(makeBrowser, (other) =>
                  other.signUp(newEmails.at(-1) ?? otherEmail),
                ),
              ),
            waitADay: () => answerOf(TestClock.adjust("24 hours")),
            signIn: () => answerOf(browser.signIn(emails.at(-1) ?? otherEmail)),
            signInWithFormerEmail: () => answerOf(browser.signIn(emails.at(-2) ?? otherEmail)),
          };

          for (const { event, state } of walk) {
            taken.push(event.type);
            const answer = yield* steps[event.type]();

            assert.deepStrictEqual(
              {
                answer,
                email: (yield* browser.me).email,
                pendingEmail: yield* browser.pendingEmail,
              },
              {
                answer: state.context.answer,
                email: emails.at(-1),
                pendingEmail: state.value === "pending" ? newEmails.at(-1) : null,
              },
              taken.join(" → "),
            );
          }
        }
      }),
    // Past the default 5 seconds: an argon2 hash or more for most steps.
    60_000,
  );
});
