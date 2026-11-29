import { Result } from "effect";
import { describe, expect, it, vi } from "vite-plus/test";

import { rollbackArgs } from "#/database/rollback-args.ts";

vi.setConfig({ testTimeout: 5000 });

describe("rollbackArgs()", () => {
  it("reverts the latest migration when given nothing", () => {
    expect.hasAssertions();

    expect(rollbackArgs([])).toStrictEqual(Result.succeed({ to: undefined }));
  });

  it("reads the id of --to", () => {
    expect.hasAssertions();

    expect(rollbackArgs(["--to", "2"])).toStrictEqual(Result.succeed({ to: 2 }));
    expect(rollbackArgs(["--to=0"])).toStrictEqual(Result.succeed({ to: 0 }));
  });

  it("refuses an id of --to that is not a whole number at or above 0", () => {
    expect.hasAssertions();

    const refused = Result.fail("--to takes the id of a migration: a whole number, 0 or more.");
    expect(rollbackArgs(["--to", "two"])).toStrictEqual(refused);
    expect(rollbackArgs(["--to=-1"])).toStrictEqual(refused);
    expect(rollbackArgs(["--to", "1.5"])).toStrictEqual(refused);
    expect(rollbackArgs(["--to", ""])).toStrictEqual(refused);
  });

  it("refuses an option it does not know", () => {
    expect.hasAssertions();

    expect(Result.isFailure(rollbackArgs(["--all"]))).toBe(true);
    expect(Result.isFailure(rollbackArgs(["3"]))).toBe(true);
  });
});
