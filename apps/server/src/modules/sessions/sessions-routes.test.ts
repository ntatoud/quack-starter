import { Schema } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";
import { jsonAs, handler, attempt, signUp } from "#/server-fixtures.ts";

vi.setConfig({ testTimeout: 5000 });

const aNumber: unknown = expect.any(Number);

const WithRetryAfter = Schema.StructWithRest(Schema.Struct({ retryAfter: Schema.Finite }), [
  Schema.Record(Schema.String, Schema.Unknown),
]);

const signIn = attempt("/api/sign-in");

async function askForPasswordReset(email: string, from: string): Promise<Response> {
  return await handler(
    new Request("http://api.test/api/password-reset", {
      body: JSON.stringify({ email }),
      headers: { "content-type": "application/json", "x-forwarded-for": from },
      method: "POST",
    }),
  );
}

describe("server routes, attempt limits", () => {
  it("answers the 21st Password Reset asked from an address with 429, whatever the emails", async () => {
    expect.hasAssertions();

    const asked = await Promise.all(
      Array.from(
        { length: 20 },
        async (_item, visitor) =>
          await askForPasswordReset(`forgetful-${visitor}@example.com`, "203.0.113.90"),
      ),
    );

    expect(asked.map((response) => response.status)).toStrictEqual(
      Array.from({ length: 20 }, () => 202),
    );
    await expect(
      askForPasswordReset("forgetful-20@example.com", "203.0.113.90"),
    ).resolves.toHaveProperty("status", 429);
    await expect(
      askForPasswordReset("forgetful-20@example.com", "203.0.113.91"),
    ).resolves.toHaveProperty("status", 202);
  });

  it("answers the 11th sign-up of an address with 429 TooManyAttempts, and tells the addresses apart by X-Forwarded-For", async () => {
    expect.hasAssertions();

    const signedUp = await Promise.all(
      Array.from(
        { length: 10 },
        async (_item, visitor) =>
          await signUp(`visitor-${visitor}@example.com`, { from: "203.0.113.7" }),
      ),
    );

    expect(signedUp.map((response) => response.status)).toStrictEqual(
      Array.from({ length: 10 }, () => 200),
    );

    const refused = await signUp("visitor-10@example.com", { from: "203.0.113.7" });
    const fromAnotherAddress = await signUp("visitor-10@example.com", { from: "203.0.113.8" });

    const body = await jsonAs(refused, WithRetryAfter);

    expect({
      body,
      fromAnotherAddress: fromAnotherAddress.status,
      setCookie: refused.headers.getSetCookie(),
      status: refused.status,
    }).toStrictEqual({
      body: { _tag: "TooManyAttempts", retryAfter: aNumber },
      fromAnotherAddress: 200,
      setCookie: [],
      status: 429,
    });
    expect(body.retryAfter).toBeGreaterThan(3500);
    expect(body.retryAfter).toBeLessThanOrEqual(3600);
  });

  it("answers a sign-in with 429 TooManyAttempts after 5 failures on the email, from any address", async () => {
    expect.hasAssertions();

    await signUp("hedy@example.com", { from: "203.0.113.20" });

    const failed = await Promise.all(
      Array.from(
        { length: 5 },
        async (_item, failure) =>
          await signIn("hedy@example.com", {
            from: `203.0.113.${21 + failure}`,
            password: "not the password of hedy",
          }),
      ),
    );

    expect(failed.map((response) => response.status)).toStrictEqual([401, 401, 401, 401, 401]);

    const response = await signIn("hedy@example.com", { from: "203.0.113.30" });

    expect(response.status).toBe(429);
    const body = await jsonAs(response, WithRetryAfter);
    expect(body).toStrictEqual({ _tag: "TooManyAttempts", retryAfter: aNumber });
    expect(body.retryAfter).toBeGreaterThan(800);
    expect(body.retryAfter).toBeLessThanOrEqual(900);
  });

  it("lets 5 of the sign-ins that fail at once on an email through, and refuses the others", async () => {
    expect.hasAssertions();

    await signUp("joan@example.com", { from: "203.0.113.40" });

    const responses = await Promise.all(
      Array.from(
        { length: 12 },
        async () =>
          await signIn("joan@example.com", {
            from: "203.0.113.41",
            password: "not the password of joan",
          }),
      ),
    );

    const statuses = responses
      .map((response) => response.status)
      .toSorted((left, right) => left - right);

    expect(statuses).toStrictEqual([
      ...Array.from({ length: 5 }, () => 401),
      ...Array.from({ length: 7 }, () => 429),
    ]);
  });
});
