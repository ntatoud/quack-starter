import { assert, it } from "@effect/vitest";
import type { Email } from "@quack/contracts/identity/user";
import { ConfigProvider, Duration, Effect, Exit, Layer, Redacted } from "effect";
import { HttpServer } from "effect/http";
import { TestClock } from "effect/testing";

import { PendingEmailOfLinks } from "#/modules/email-change/index.ts";
import { IdentityModule } from "#/modules/identity/index.ts";
import { LinkTokens } from "#/modules/link-tokens/index.ts";
import { MailerMemory } from "#/modules/mail/index.ts";
import { PasswordResetModule } from "#/modules/password-reset/index.ts";
import { Sessions, SessionsModule } from "#/modules/sessions/index.ts";
import {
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

// The identity endpoints too: the browser calls them.
const PasswordResetApi = (env: Record<string, string>) =>
  Layer.mergeAll(PasswordResetModule, IdentityModule).pipe(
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

// Every browser of these tests has the same address, none.
const withApi = (
  env: Record<string, string> = { SIGN_UPS_PER_IP: "1000", PASSWORD_RESETS_PER_IP: "1000" },
) => Effect.provide(PasswordResetApi(env));

const newPassword = Redacted.make("a brand new password, chosen");

const resetTokenOf = (email: string, nth = 1) => mailedTokenOf(email, "/reset-password", nth);

const aUserWithStatus = (email: string, status: "invited" | "suspended") =>
  aUser({ email: asTyped(email), status });

const refusal = (error: { readonly _tag: string; readonly retryAfter?: number } | undefined) => ({
  _tag: error?._tag,
  retryAfter: error?.retryAfter,
});

it.effect("answers an unknown email and a known one the same: 202, and mails only the User", () =>
  Effect.gen(function* () {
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
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("reset.origin@example.com"));

    yield* browser.requestPasswordReset(asTyped(" Reset.Origin@Example.com "));

    const [mail] = yield* mailsTo("reset.origin@example.com", 1);
    assert.match(mail?.html ?? "", /https:\/\/quack\.test\/reset-password\?token=/);
    assert.match(mail?.text ?? "", /lasts 1 hour/);
  }).pipe(withApi()),
);

it.effect("mails nothing to a suspended or an invited User, and answers the same", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;
    yield* aUserWithStatus("reset.suspended@example.com", "suspended");
    yield* aUserWithStatus("reset.invited@example.com", "invited");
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
  }).pipe(withApi()),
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
  }).pipe(withApi()),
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
  }).pipe(withApi()),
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
  }).pipe(withApi()),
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
  }).pipe(withApi()),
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
  }).pipe(withApi()),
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
  }).pipe(withApi()),
);

it.effect("fails with ExpiredLink for a token it never gave", () =>
  Effect.gen(function* () {
    const browser = yield* makeBrowser;

    const error = yield* browser.confirmPasswordReset("not-a-token", newPassword).pipe(Effect.flip);

    assert.strictEqual(error._tag, "ExpiredLink");
  }).pipe(withApi()),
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
  }).pipe(withApi()),
);

it.effect("refuses a request past the limit on the email, known or not: TooManyAttempts", () =>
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
  }).pipe(withApi({ PASSWORD_RESETS_PER_EMAIL: "3" })),
);
