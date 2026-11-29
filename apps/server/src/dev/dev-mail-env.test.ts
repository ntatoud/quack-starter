import { describe, expect, it, vi } from "vite-plus/test";

import { devMailEnv } from "#/dev/dev-mail-env.ts";

vi.setConfig({ testTimeout: 5000 });

describe("devMailEnv()", () => {
  it("sends to the Mailpit of compose.yaml, from Quack", () => {
    expect.hasAssertions();

    expect(devMailEnv({})).toStrictEqual({
      MAIL_FROM: "Quack <no-reply@quack.dev>",
      SMTP_URL: "smtp://127.0.0.1:10250",
    });
  });

  it("keeps the SMTP server and the sender already set", () => {
    expect.hasAssertions();

    const env = { MAIL_FROM: "Ops <ops@example.com>", SMTP_URL: "smtp://mail.example.com:587" };

    expect(devMailEnv(env)).toStrictEqual(env);
  });
});
