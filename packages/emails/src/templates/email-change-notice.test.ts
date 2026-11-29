import { describe, expect, it, vi } from "vite-plus/test";
import { brand } from "@quack/brand/brand";
import { emailChangeNotice } from "#/templates/email-change-notice.tsx";

vi.setConfig({ testTimeout: 5000 });

describe("emailChangeNotice()", () => {
  it("names the email asked for, masked, in the html and the text", async () => {
    expect.hasAssertions();

    const email = await emailChangeNotice({ newEmail: "jane.doe@example.com" });

    expect(email.subject).toBe(`Your ${brand.name} email is changing`);
    expect(email.html).toContain("j***@example.com");
    expect(email.text).toContain("j***@example.com");
    expect(email.html).not.toContain("jane.doe");
    expect(email.text).not.toContain("jane.doe");
  });
});
