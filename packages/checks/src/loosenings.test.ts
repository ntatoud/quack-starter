import { describe, expect, it, vi } from "vite-plus/test";

import { parseJsonc } from "#/jsonc.ts";
import type { Json } from "#/jsonc.ts";
import { fallowLoosenings, lintLoosenings } from "#/loosenings.ts";

vi.setConfig({ testTimeout: 5000 });

const lint = {
  categories: { correctness: "error", perf: "error" },
  ignorePatterns: ["dist"],
  jsPlugins: ["@quack/oxlint-plugin"],
  options: { denyWarnings: true, reportUnusedDisableDirectives: "error" },
  overrides: [{ files: ["**/*.test.ts"], rules: { "eslint/no-await-in-loop": "off" } }],
  plugins: ["eslint", "react"],
  rules: {
    "eslint/no-console": "error",
    "quack/test-placement": ["error", { allow: ["a/*.test.ts"] }],
  },
  settings: { shadcn: { themeImports: ["^@quack/ui/"] } },
} as const;

function changed(change: (config: typeof lint) => Json): readonly string[] {
  return lintLoosenings(lint, change(structuredClone(lint)));
}

describe("lintLoosenings()", () => {
  it("passes the same config", () => {
    expect.hasAssertions();

    expect(lintLoosenings(lint, structuredClone(lint))).toStrictEqual([]);
  });

  it("passes what only tightens", () => {
    expect.hasAssertions();

    expect(
      changed((config) => ({
        ...config,
        categories: { ...config.categories, suspicious: "warn" },
        ignorePatterns: [],
        overrides: [
          ...config.overrides,
          { files: ["apps/server/**"], rules: { "quack/no-sql-unsafe": "error" } },
        ],
        plugins: [...config.plugins, "unicorn"],
        rules: {
          ...config.rules,
          "eslint/no-debugger": "error",
        },
        settings: { shadcn: { themeImports: [] } },
      })),
    ).toStrictEqual([]);
  });

  it("refuses a rule turned down, removed, or set below error", () => {
    expect.hasAssertions();

    expect(
      changed((config) => ({
        ...config,
        rules: {
          "eslint/eqeqeq": "warn",
          "quack/test-placement": config.rules["quack/test-placement"],
        },
      })),
    ).toStrictEqual([
      "lint.rules.eslint/no-console: removed, it falls back to its default",
      'lint.rules.eslint/eqeqeq: set to "warn"',
    ]);

    expect(
      changed((config) => ({
        ...config,
        rules: { ...config.rules, "eslint/no-console": ["warn"] },
      })),
    ).toStrictEqual(['lint.rules.eslint/no-console: "error" → ["warn"]']);
  });

  it("names what a rule's options add", () => {
    expect.hasAssertions();

    expect(
      changed((config) => ({
        ...config,
        rules: {
          ...config.rules,
          "quack/test-placement": ["error", { allow: ["a/*.test.ts", "b/**"] }],
        },
      })),
    ).toStrictEqual(['lint.rules.quack/test-placement[0].allow: adds "b/**"']);
  });

  it("counts options it cannot judge as loosened", () => {
    expect.hasAssertions();

    // An entry gone from `allow` tightens, one gone from a `never` list loosens: only the rule knows.
    expect(
      changed((config) => ({
        ...config,
        rules: { ...config.rules, "quack/test-placement": ["error", { allow: [] }] },
      })),
    ).toStrictEqual(["lint.rules.quack/test-placement: its options changed"]);
  });

  it("refuses a category turned down, and warnings or stale directives let through", () => {
    expect.hasAssertions();

    expect(
      changed((config) => ({
        ...config,
        categories: { correctness: "error", perf: "warn" },
        options: { denyWarnings: false, reportUnusedDisableDirectives: "warn" },
      })),
    ).toStrictEqual([
      'lint.categories.perf: "error" → "warn"',
      "lint.options.denyWarnings: false, so warnings pass",
      'lint.options.reportUnusedDisableDirectives: "error" → "warn"',
    ]);
  });

  it("refuses a plugin removed and an ignore added", () => {
    expect.hasAssertions();

    expect(
      changed((config) => ({
        ...config,
        ignorePatterns: ["dist", "src/legacy"],
        plugins: ["eslint"],
      })),
    ).toStrictEqual(['lint.plugins: removes "react"', 'lint.ignorePatterns: adds "src/legacy"']);
  });

  it("judges an override against the rule it overrides", () => {
    expect.hasAssertions();

    expect(
      changed((config) => ({
        ...config,
        overrides: [
          ...config.overrides,
          {
            files: ["src/legacy/**"],
            rules: { "eslint/no-console": "off", "eslint/no-eval": "error" },
          },
        ],
      })),
    ).toStrictEqual([
      'lint.overrides[files=["src/legacy/**"]].rules.eslint/no-console: "error" → "off"',
    ]);
  });

  it("refuses an override widened to more files", () => {
    expect.hasAssertions();

    expect(
      changed((config) => ({
        ...config,
        overrides: [
          { files: ["**/*.test.ts", "**/*.ts"], rules: { "eslint/no-await-in-loop": "off" } },
        ],
      })),
    ).toStrictEqual([
      'lint.overrides[files=["**/*.test.ts","**/*.ts"]].rules.eslint/no-await-in-loop: set to "off"',
    ]);
  });

  it("refuses a removed override that turned a rule on", () => {
    expect.hasAssertions();

    const strict = {
      ...lint,
      overrides: [
        ...lint.overrides,
        { files: ["apps/server/**"], rules: { "quack/no-sql-unsafe": "error" } },
      ],
    };

    expect(lintLoosenings(strict, lint)).toStrictEqual([
      'lint.overrides[files=["apps/server/**"]]: removed, with the rules it turned on',
    ]);
  });

  it("refuses settings that allow more", () => {
    expect.hasAssertions();

    expect(
      changed((config) => ({
        ...config,
        settings: { shadcn: { themeImports: ["^@quack/ui/", "^lucide-react$"] } },
      })),
    ).toStrictEqual(['lint.settings.shadcn.themeImports: adds "^lucide-react$"']);
  });
});

const fallow = parseJsonc(`{
  // Run through a script fallow cannot read.
  "entry": ["src/main.ts"],
  "ignoreExportsUsedInFile": false,
  /* Every rule fails the run. */
  "rules": { "unused-files": "error", "coverage-gaps": "off", },
}`);

describe("fallowLoosenings()", () => {
  it("reads comments and trailing commas", () => {
    expect.hasAssertions();

    expect(fallow).toStrictEqual({
      entry: ["src/main.ts"],
      ignoreExportsUsedInFile: false,
      rules: { "coverage-gaps": "off", "unused-files": "error" },
    });
  });

  it("passes a rule turned up and an entry removed", () => {
    expect.hasAssertions();

    expect(
      fallowLoosenings(fallow, {
        entry: [],
        ignoreExportsUsedInFile: false,
        rules: { "coverage-gaps": "warn", "unused-files": "error" },
      }),
    ).toStrictEqual([]);
  });

  it("refuses a rule turned down, an entry or an ignore added, and a setting changed", () => {
    expect.hasAssertions();

    expect(
      fallowLoosenings(fallow, {
        entry: ["src/main.ts", "src/**"],
        ignoreDependencies: ["left-pad"],
        ignoreExportsUsedInFile: true,
        rules: { "coverage-gaps": "off", "unused-files": "warn" },
      }),
    ).toStrictEqual([
      'fallow.rules.unused-files: "error" → "warn"',
      'fallow.entry: adds "src/**"',
      'fallow.ignoreDependencies: adds "left-pad"',
      "fallow.ignoreExportsUsedInFile: false → true",
    ]);
  });
});
