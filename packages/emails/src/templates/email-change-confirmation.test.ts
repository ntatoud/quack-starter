import { brand } from "@quack/brand/brand";
import { Duration } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";
import { emailChangeConfirmation } from "#/templates/email-change-confirmation.tsx";

vi.setConfig({ testTimeout: 5000 });

describe("emailChangeConfirmation()", () => {
  it("links to the confirmation of the email change, in the html and the text", async () => {
    expect.hasAssertions();

    const url = "https://quack.test/confirm-email?token=email-change-token-1";

    const email = await emailChangeConfirmation({ lifetime: Duration.hours(24), url });

    expect(email.subject).toBe(`Confirm your new ${brand.name} email`);
    expect(email.html).toContain(url);
    expect(email.text).toContain(url);
    expect(email.text).toContain("It lasts 24 hours ");
  });
});
