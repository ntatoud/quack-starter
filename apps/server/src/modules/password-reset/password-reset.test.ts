import { assert, it } from "@effect/vitest";
import { Email } from "@quack/contracts/identity/user";
import { Duration, Effect, Exit, Redacted } from "effect";
import { TestClock } from "effect/testing";

import type { SentMails } from "#/modules/mail/index.ts";
import {
  aUser,
  mailedTokenOf,
  mailsTo,
  makeBrowser,
  setStatus,
  testApi,
} from "#/modules/testing/index.ts";
import type { TestApi, WithTestApi } from "#/modules/testing/index.ts";

const password = Redacted.make("correct horse battery staple");

/** The email as typed, not normalized: the server must normalize it. */
function asTyped(email: string): Email {
  return Email.make(email);
}

function passwordResetApi(env: Readonly<Record<string, string>>): TestApi {
  return testApi({ env: { PUBLIC_URL: "https://quack.test/ignored", ...env } });
}

// Every browser of these tests has the same address, none.
const roomyLimits = { PASSWORD_RESETS_PER_IP: "1000", SIGN_UPS_PER_IP: "1000" };

function withApi(env: Readonly<Record<string, string>> = roomyLimits): WithTestApi {
  return Effect.provide(passwordResetApi(env));
}

const newPassword = Redacted.make("a brand new password, chosen");

function resetTokenOf(email: string, nth = 1): Effect.Effect<string, never, SentMails> {
  return mailedTokenOf(email, "/reset-password", nth);
}

interface Refusal {
  readonly _tag: string | undefined;
  readonly retryAfter: number | undefined;
}

function refusal(
  error: { readonly _tag: string; readonly retryAfter?: number } | undefined,
): Refusal {
  return {
    _tag: error?._tag,
    retryAfter: error?.retryAfter,
  };
}

it.effect("answers an unknown email and a known one the same: 202, and mails only the User", () =>
  Effect.gen(function* answersUnknownEmailKnown() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("reset.ada@example.com"));

    const known = yield* browser.requestPasswordReset(asTyped("reset.ada@example.com"));
    const unknown = yield* browser.requestPasswordReset(asTyped("reset.nobody@example.com"));

    assert.strictEqual(known, 202);
    assert.strictEqual(unknown, 202);
    assert.lengthOf(yield* mailsTo("reset.ada@example.com", 1), 1);
    assert.lengthOf(yield* mailsTo("reset.nobody@example.com", 0), 0);
  }).pipe(withApi()),
);

it.effect("mails a link to the web app's origin, never to the request's", () =>
  Effect.gen(function* mailsLinkWebApp() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("reset.origin@example.com"));

    yield* browser.requestPasswordReset(asTyped(" Reset.Origin@Example.com "));

    const [mail] = yield* mailsTo("reset.origin@example.com", 1);
    assert.match(mail?.html ?? "", /https:\/\/quack\.test\/reset-password\?token=/u);
    assert.match(mail?.text ?? "", /lasts 1 hour/u);
  }).pipe(withApi()),
);

it.effect("mails nothing to a suspended or an invited User, and answers the same", () =>
  Effect.gen(function* mailsNothingSuspendedOr() {
    const browser = yield* makeBrowser;
    yield* aUser({ email: asTyped("reset.suspended@example.com"), status: "suspended" });
    yield* aUser({ email: asTyped("reset.invited@example.com"), status: "invited" });
    yield* browser.signUp(asTyped("reset.active@example.com"));

    const suspended = yield* browser.requestPasswordReset(asTyped("reset.suspended@example.com"));

    const invited = yield* browser.requestPasswordReset(asTyped("reset.invited@example.com"));
    // Asked last: once its mail is sent, the requests before it are done.
    yield* browser.requestPasswordReset(asTyped("reset.active@example.com"));
    yield* mailsTo("reset.active@example.com", 1);

    assert.deepStrictEqual([suspended, invited], [202, 202]);
    assert.lengthOf(yield* mailsTo("reset.suspended@example.com", 0), 0);
    assert.lengthOf(yield* mailsTo("reset.invited@example.com", 0), 0);
  }).pipe(withApi()),
);

it.effect("sets the new password: the User signs in with it, and no longer with the old one", () =>
  Effect.gen(function* setsNewPasswordUser() {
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
  }).pipe(withApi()),
);

it.effect("ends every Session of the User, and opens none", () =>
  Effect.gen(function* endsEverySessionUser() {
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
  }).pipe(withApi()),
);

it.effect("uses a link once: a second confirm fails with ExpiredLink", () =>
  Effect.gen(function* usesLinkOnceSecond() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("reset.once@example.com"));
    yield* browser.requestPasswordReset(asTyped("reset.once@example.com"));
    const token = yield* resetTokenOf("reset.once@example.com");

    yield* browser.confirmPasswordReset(token, newPassword);
    const again = yield* browser.confirmPasswordReset(token, password).pipe(Effect.flip);

    assert.strictEqual(again._tag, "ExpiredLink");
    yield* browser.signIn(asTyped("reset.once@example.com"), newPassword);
  }).pipe(withApi()),
);

it.effect("uses a link once, even by two confirms at once", () =>
  Effect.gen(function* usesLinkOnceEven() {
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

    assert.lengthOf(
      confirms.filter((exit) => Exit.isSuccess(exit)),
      1,
    );
  }).pipe(withApi()),
);

it.effect("leaves one working link when the User asks twice at once", () =>
  Effect.gen(function* leavesOneWorkingLink() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("reset.asked.twice@example.com"));

    yield* Effect.all(
      [1, 2].map(() => browser.requestPasswordReset(asTyped("reset.asked.twice@example.com"))),
      { concurrency: "unbounded" },
    );

    const tokens = (yield* mailsTo("reset.asked.twice@example.com", 2)).map((mail) => {
      const { token } = /\/reset-password\?token=(?<token>[\w-]+)/u.exec(mail.text)?.groups ?? {};

      return token ?? "";
    });

    const confirms = yield* Effect.all(
      tokens.map((token) => Effect.exit(browser.confirmPasswordReset(token, newPassword))),
    );

    assert.lengthOf(tokens, 2);
    assert.lengthOf(
      confirms.filter((exit) => Exit.isSuccess(exit)),
      1,
    );
  }).pipe(withApi()),
);

it.effect("refuses a link after 1 hour, and takes it one second before", () =>
  Effect.gen(function* refusesLinkAfter1() {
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
  }).pipe(withApi()),
);

it.effect("invalidates the earlier links of the User when they ask again", () =>
  Effect.gen(function* invalidatesEarlierLinksUser() {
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
  }).pipe(withApi()),
);

it.effect("fails with ExpiredLink for a token it never gave", () =>
  Effect.gen(function* failsExpiredLinkTokenNever() {
    const browser = yield* makeBrowser;

    const error = yield* browser.confirmPasswordReset("not-a-token", newPassword).pipe(Effect.flip);

    assert.strictEqual(error._tag, "ExpiredLink");
  }).pipe(withApi()),
);

it.effect("fails with ExpiredLink for a User suspended after asking", () =>
  Effect.gen(function* failsExpiredLinkUserSuspended() {
    const browser = yield* makeBrowser;
    const { user } = yield* browser.signUp(asTyped("reset.later.suspended@example.com"));
    yield* browser.requestPasswordReset(asTyped("reset.later.suspended@example.com"));
    const token = yield* resetTokenOf("reset.later.suspended@example.com");
    yield* setStatus(user.id, "suspended");

    const error = yield* browser.confirmPasswordReset(token, newPassword).pipe(Effect.flip);

    assert.strictEqual(error._tag, "ExpiredLink");
  }).pipe(withApi()),
);

it.effect("refuses a request past the limit on the email, known or not: TooManyAttempts", () =>
  Effect.gen(function* refusesRequestPastLimit() {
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
  }).pipe(withApi({ PASSWORD_RESETS_PER_EMAIL: "3" })),
);
