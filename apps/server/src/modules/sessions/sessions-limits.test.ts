import { assert, it } from "@effect/vitest";
import { Email } from "@quack/contracts/identity/user";
import { Duration, Effect, Exit, Redacted } from "effect";
import { TestClock } from "effect/testing";

import { makeBrowser, testApi } from "#/modules/testing/index.ts";
import type { WithTestApi } from "#/modules/testing/index.ts";

/** The email as typed, not normalized: the server must normalize it. */
function asTyped(email: string): Email {
  return Email.make(email);
}

const wrongPassword = Redacted.make("not the password of anyone");

/** A fresh database and fresh counters, with the limits of `env` over those of an unset config. */
function withLimits(env: Readonly<Record<string, string>> = {}): WithTestApi {
  return Effect.provide(testApi({ env }));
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

type Browser = Readonly<Effect.Success<typeof makeBrowser>>;

function failSignIn(
  browser: Browser,
  email: string,
  times: number,
): Effect.Effect<
  Effect.Error<ReturnType<Browser["signIn"]>>[],
  Effect.Success<ReturnType<Browser["signIn"]>>
> {
  return Effect.forEach(Array.from({ length: times }), () =>
    Effect.flip(browser.signIn(asTyped(email), wrongPassword)),
  );
}

it.effect("refuses a sign-in after 5 failures on the email in 15 minutes: TooManyAttempts", () =>
  Effect.gen(function* refusesSignAfter5() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("ada@example.com"));
    yield* browser.signUp(asTyped("grace@example.com"));

    const failures = yield* failSignIn(browser, "ada@example.com", 5);
    // The password is the right one: the answer does not depend on it.
    const error = yield* browser.signIn(asTyped(" Ada@Example.com ")).pipe(Effect.flip);

    assert.deepStrictEqual(
      failures.map((failure) => failure._tag),
      Array.from({ length: 5 }, () => "InvalidCredentials"),
    );
    assert.strictEqual(error._tag, "TooManyAttempts");
    assert.strictEqual(
      (yield* browser.signIn(asTyped("grace@example.com"))).user.email,
      "grace@example.com",
    );
  }).pipe(withLimits()),
);

it.effect("says how long to wait in retryAfter: the seconds left in the window", () =>
  Effect.gen(function* saysHowLongWait() {
    const browser = yield* makeBrowser;
    yield* failSignIn(browser, "ada@example.com", 1);
    yield* TestClock.adjust("4 minutes");
    yield* failSignIn(browser, "ada@example.com", 4);

    const atOnce = yield* browser.signIn(asTyped("ada@example.com")).pipe(Effect.flip);
    yield* TestClock.adjust("10 minutes");
    yield* TestClock.adjust("59500 millis");
    const atTheEnd = yield* browser.signIn(asTyped("ada@example.com")).pipe(Effect.flip);

    assert.deepStrictEqual(refusal(atOnce), { _tag: "TooManyAttempts", retryAfter: 660 });
    assert.deepStrictEqual(refusal(atTheEnd), { _tag: "TooManyAttempts", retryAfter: 1 });
  }).pipe(withLimits()),
);

it.effect("counts the failures on an email no User has, and refuses it the same way", () =>
  Effect.gen(function* countsFailuresEmailNo() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("ada@example.com"));

    yield* failSignIn(browser, "ada@example.com", 5);
    const known = yield* browser.signIn(asTyped("ada@example.com")).pipe(Effect.flip);
    const failures = yield* failSignIn(browser, "nobody@example.com", 5);
    const unknown = yield* browser.signIn(asTyped("nobody@example.com")).pipe(Effect.flip);

    assert.strictEqual(failures[4]?._tag, "InvalidCredentials");
    assert.strictEqual(unknown._tag, "TooManyAttempts");
    assert.deepStrictEqual(refusal(unknown), refusal(known));
  }).pipe(withLimits()),
);

it.effect("sets the counter of the email back to zero when a sign-in succeeds", () =>
  Effect.gen(function* setsCounterEmailBack() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("ada@example.com"));
    yield* failSignIn(browser, "ada@example.com", 4);

    yield* browser.signIn(asTyped("ada@example.com"));

    const failures = yield* failSignIn(browser, "ada@example.com", 5);
    assert.deepStrictEqual(
      failures.map((failure) => failure._tag),
      Array.from({ length: 5 }, () => "InvalidCredentials"),
    );
    const error = yield* browser.signIn(asTyped("ada@example.com")).pipe(Effect.flip);
    assert.strictEqual(error._tag, "TooManyAttempts");
  }).pipe(withLimits()),
);

it.effect("opens the next window when the 15 minutes end: the refusal is temporary", () =>
  Effect.gen(function* opensNextWindowWhen() {
    const browser = yield* makeBrowser;
    const { user } = yield* browser.signUp(asTyped("ada@example.com"));
    yield* failSignIn(browser, "ada@example.com", 5);

    yield* TestClock.adjust(Duration.subtract(Duration.minutes(15), Duration.seconds(1)));
    const refused = yield* failSignIn(browser, "ada@example.com", 3);
    yield* TestClock.adjust("1 second");

    assert.deepStrictEqual(refusal(refused[2]), { _tag: "TooManyAttempts", retryAfter: 1 });
    assert.strictEqual((yield* browser.signIn(asTyped("ada@example.com"))).user.id, user.id);
    const failures = yield* failSignIn(browser, "ada@example.com", 6);
    assert.strictEqual(failures[4]?._tag, "InvalidCredentials");
    assert.deepStrictEqual(refusal(failures[5]), { _tag: "TooManyAttempts", retryAfter: 900 });
  }).pipe(withLimits()),
);

it.effect(
  "refuses every sign-in from an address after 20 failures in 15 minutes, whatever the email",
  () =>
    Effect.gen(function* refusesEverySignAddress() {
      const browser = yield* makeBrowser;
      const { user } = yield* browser.signUp(asTyped("ada@example.com"));

      for (const guessed of Array.from({ length: 4 }).keys()) {
        yield* failSignIn(browser, `guessed-${guessed}@example.com`, 4);
      }

      yield* failSignIn(browser, "guessed-4@example.com", 3);
      // A sign-in that succeeds leaves the counter of the address as it is: 19 failures.
      assert.strictEqual((yield* browser.signIn(asTyped("ada@example.com"))).user.id, user.id);
      const twentieth = yield* failSignIn(browser, "guessed-4@example.com", 1);

      const onAnotherEmail = yield* failSignIn(browser, "guessed-5@example.com", 1);

      const withTheRightPassword = yield* browser
        .signIn(asTyped("ada@example.com"))
        .pipe(Effect.flip);

      assert.strictEqual(twentieth[0]?._tag, "InvalidCredentials");
      assert.deepStrictEqual(refusal(onAnotherEmail[0]), {
        _tag: "TooManyAttempts",
        retryAfter: 900,
      });
      assert.deepStrictEqual(refusal(withTheRightPassword), {
        _tag: "TooManyAttempts",
        retryAfter: 900,
      });

      yield* TestClock.adjust("15 minutes");
      assert.strictEqual((yield* browser.signIn(asTyped("ada@example.com"))).user.id, user.id);
    }).pipe(withLimits()),
);

it.effect("refuses a sign-up after 10 from the address in one hour, the failed ones included", () =>
  Effect.gen(function* refusesSignUpAfter() {
    const browser = yield* makeBrowser;

    for (const visitor of Array.from({ length: 8 }).keys()) {
      yield* browser.signUp(asTyped(`visitor-${visitor}@example.com`));
    }

    const taken = yield* Effect.forEach(Array.from({ length: 2 }), () =>
      Effect.flip(browser.signUp(asTyped("visitor-0@example.com"))),
    );

    yield* TestClock.adjust("20 minutes");
    const eleventh = yield* browser.signUp(asTyped("visitor-8@example.com")).pipe(Effect.flip);

    // The same answer for an email a User has: it does not say so.
    const onTakenEmail = yield* browser.signUp(asTyped("visitor-0@example.com")).pipe(Effect.flip);

    assert.deepStrictEqual(
      taken.map((error) => error._tag),
      ["EmailAlreadyTaken", "EmailAlreadyTaken"],
    );
    assert.deepStrictEqual(refusal(eleventh), { _tag: "TooManyAttempts", retryAfter: 2400 });
    assert.deepStrictEqual(refusal(onTakenEmail), refusal(eleventh));
    yield* browser.signIn(asTyped("visitor-1@example.com"));

    yield* TestClock.adjust("40 minutes");
    const { user } = yield* browser.signUp(asTyped("visitor-8@example.com"));
    assert.strictEqual(user.email, "visitor-8@example.com");
  }).pipe(withLimits()),
);

it.effect("does not start with a limit under 1, which would refuse nothing", () =>
  Effect.gen(function* doesNotStartLimit() {
    const started = yield* makeBrowser.pipe(withLimits({ SIGN_UPS_PER_IP: "0" }), Effect.exit);

    assert.isTrue(Exit.isFailure(started));
  }),
);

it.effect("takes its limits and its windows from the config", () =>
  Effect.gen(function* takesLimitsWindowsConfig() {
    const browser = yield* makeBrowser;
    yield* browser.signUp(asTyped("ada@example.com"));
    yield* browser.signUp(asTyped("grace@example.com"));

    const thirdSignUp = yield* browser.signUp(asTyped("linus@example.com")).pipe(Effect.flip);
    const signIns = yield* failSignIn(browser, "ada@example.com", 3);
    yield* failSignIn(browser, "grace@example.com", 1);
    const fromTheAddress = yield* failSignIn(browser, "linus@example.com", 1);

    assert.deepStrictEqual(refusal(thirdSignUp), { _tag: "TooManyAttempts", retryAfter: 7200 });
    assert.strictEqual(signIns[1]?._tag, "InvalidCredentials");
    assert.deepStrictEqual(refusal(signIns[2]), { _tag: "TooManyAttempts", retryAfter: 60 });
    assert.deepStrictEqual(refusal(fromTheAddress[0]), {
      _tag: "TooManyAttempts",
      retryAfter: 30,
    });
  }).pipe(
    withLimits({
      SIGN_IN_FAILURES_PER_EMAIL: "2",
      SIGN_IN_FAILURES_PER_EMAIL_WINDOW: "1 minute",
      SIGN_IN_FAILURES_PER_IP: "3",
      SIGN_IN_FAILURES_PER_IP_WINDOW: "30 seconds",
      SIGN_UPS_PER_IP: "2",
      SIGN_UPS_PER_IP_WINDOW: "2 hours",
    }),
  ),
);
