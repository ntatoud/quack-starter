import { describe, expect, it, vi } from "vite-plus/test";

import { ratchet, tally } from "#/lint-ratchet.ts";
import type { Diagnostic } from "#/lint-ratchet.ts";

vi.setConfig({ testTimeout: 5000 });

function diagnostic(filename: string, code?: string): Diagnostic {
  return { code, filename };
}

describe("tally()", () => {
  it("counts the errors of each file and rule, a diagnostic with no rule under oxlint(unnamed)", () => {
    expect.hasAssertions();

    expect(
      tally([
        diagnostic("src/b.ts", "eslint(no-console)"),
        diagnostic("src/a.ts", "eslint(no-console)"),
        diagnostic("src/b.ts", "eslint(no-console)"),
        diagnostic("src/b.ts"),
      ]),
    ).toStrictEqual({
      "src/a.ts eslint(no-console)": 1,
      "src/b.ts eslint(no-console)": 2,
      "src/b.ts oxlint(unnamed)": 1,
    });
  });
});

describe("ratchet() against the baseline", () => {
  it("passes when the errors match the baseline", () => {
    expect.hasAssertions();

    expect(
      ratchet({
        baseline: { "src/a.ts eslint(no-console)": 2 },
        current: { "src/a.ts eslint(no-console)": 2 },
      }),
    ).toStrictEqual([]);
  });

  it("fails on a count that grows", () => {
    expect.hasAssertions();

    expect(
      ratchet({
        baseline: { "src/a.ts eslint(no-console)": 1 },
        current: { "src/a.ts eslint(no-console)": 3 },
      }),
    ).toStrictEqual([
      "src/a.ts eslint(no-console): 3 errors, the baseline allows 1. Fix the code.",
    ]);
  });

  it("fails on a key the baseline does not hold", () => {
    expect.hasAssertions();

    expect(ratchet({ baseline: {}, current: { "src/a.ts eslint(no-debugger)": 1 } })).toStrictEqual(
      ["src/a.ts eslint(no-debugger): 1 error, the baseline allows 0. Fix the code."],
    );
  });
});

it("ratchet() fails on a count that drops below its entry, until the entry is lowered", () => {
  expect.hasAssertions();

  expect(
    ratchet({
      baseline: { "src/a.ts eslint(no-console)": 3, "src/gone.ts eslint(no-console)": 1 },
      current: { "src/a.ts eslint(no-console)": 1 },
    }),
  ).toStrictEqual([
    "src/a.ts eslint(no-console): 1 error, the baseline holds 3. Lower it: run `pnpm lint:baseline`.",
    "src/gone.ts eslint(no-console): 0 errors, the baseline holds 1. Lower it: run `pnpm lint:baseline`.",
  ]);
});

it("ratchet() judges only the linted files' entries when given files", () => {
  expect.hasAssertions();

  expect(
    ratchet({
      baseline: { "src/a.ts eslint(no-console)": 1, "src/b.ts eslint(no-console)": 2 },
      current: { "src/a.ts eslint(no-console)": 1 },
      files: ["src/a.ts"],
    }),
  ).toStrictEqual([]);
});
