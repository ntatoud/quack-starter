import { assert } from "@effect/vitest";
import { Email } from "@quack/contracts/identity/user";
import { Duration, Effect } from "effect";
import { testApi } from "#/modules/testing/index.ts";
import type { TestApi, WithTestApi } from "#/modules/testing/index.ts";

const sessionLifetime = Duration.days(30);

const maxAge = Duration.toSeconds(sessionLifetime);

/** The email as typed, not normalized: the server must normalize it. */
function asTyped(email: string): Email {
  return Email.make(email);
}

function assertCookieCleared(setCookie: readonly string[]): void {
  assert.lengthOf(setCookie, 1);
  assert.match(setCookie[0] ?? "", /^session=; .*Max-Age=0/u);
}

function sessionsApi(env: Readonly<Record<string, string>>): TestApi {
  return testApi({ env: { PUBLIC_URL: "https://quack.test/ignored", ...env } });
}

// Every browser of these tests has the same address, none: the limits are those of `sessions-limits.test.ts`.
const roomyLimits = { SIGN_UPS_PER_IP: "1000" };

function withApi(env: Readonly<Record<string, string>> = roomyLimits): WithTestApi {
  return Effect.provide(sessionsApi(env));
}

export { sessionLifetime, maxAge, asTyped, assertCookieCleared, withApi };
