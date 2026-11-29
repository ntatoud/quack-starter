import { describe, expect, it, vi } from "vite-plus/test";

import { withoutPassword } from "#/database/database.ts";

vi.setConfig({ testTimeout: 5000 });

describe("withoutPassword()", () => {
  it("masks the password of the URL", () => {
    expect.hasAssertions();

    expect(withoutPassword("postgres://quack:s3cret@db.example:5432/quack?sslmode=require")).toBe(
      "postgres://quack:***@db.example:5432/quack?sslmode=require",
    );
  });

  it("masks a password given as a parameter", () => {
    expect.hasAssertions();

    expect(withoutPassword("postgres://db.example/quack?user=quack&password=s3cret")).toBe(
      "postgres://db.example/quack?user=quack&password=***",
    );
  });

  it("leaves a URL with no password as it is", () => {
    expect.hasAssertions();

    expect(withoutPassword("postgres://quack@db.example/quack")).toBe(
      "postgres://quack@db.example/quack",
    );
  });

  it("never repeats what is not a URL, since it may hold the password", () => {
    expect.hasAssertions();

    expect(withoutPassword("quack:s3cret")).not.toContain("s3cret");
  });
});
