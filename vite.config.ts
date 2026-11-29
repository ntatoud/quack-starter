import antiSlop from "ultracite/oxlint/anti-slop";
import { defineConfig } from "vite-plus";

// .agents/skills: installed by `npx skills`, kept as its authors wrote them.
const GENERATED = [
  "**/*.gen.ts",
  "pnpm-lock.yaml",
  "dist",
  ".output",
  "node_modules",
  ".agents/skills",
];

export default defineConfig({
  staged: {
    // In order, so lint reads the formatted file. Lint runs through the ratchet, against lint-baseline.json.
    "*": [
      "vp fmt --no-error-on-unmatched-pattern",
      "node packages/checks/src/lint-ratchet-main.ts",
    ],
  },
  fmt: {
    ignorePatterns: GENERATED,
    sortPackageJson: {},
  },
  lint: {
    ignorePatterns: GENERATED,
    plugins: ["eslint", "oxc", "react", "unicorn", "typescript"],
    jsPlugins: ["@shadcn/lint", "@quack/oxlint-plugin", ...(antiSlop.jsPlugins ?? [])],
    settings: {
      shadcn: {
        ui: "@quack/ui/components",
        componentImports: ["^@quack/ui/data-table$"],
        themeImports: ["^@quack/ui/", "^@quack/brand/"],
      },
    },
    // A warning that nothing fails is never fixed: any warning fails the run, and so does a stale `oxlint-disable`.
    options: { denyWarnings: true, reportUnusedDisableDirectives: "error" },
    categories: {
      correctness: "error",
      suspicious: "error",
      perf: "error",
    },
    rules: {
      ...antiSlop.rules,
      "shadcn/no-raw-colors": "error",
      "shadcn/no-inline-styles": "error",
      "shadcn/no-unknown-classes": "error",
      "shadcn/require-static-classes": "error",
      // This repo does not justify each type assertion in a `SAFETY:` comment.
      "anti-slop/require-safety-comment-for-type-assertion": "off",
      "eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      // The web app compiles with the React Compiler, and these rules are its diagnostics: `correctness` holds only
      // some of them. The restriction ones report code the compiler gives up on, which then runs without memoization.
      "react/capitalized-calls": "error",
      "react/exhaustive-effect-dependencies": "error",
      "react/hooks": "error",
      "react/invariant": "error",
      "react/memo-dependencies": "error",
      "react/no-deriving-state-in-effects": "error",
      "react/rule-suppression": "error",
      "react/syntax": "error",
      "react/todo": "error",
      "react/unsupported-syntax": "error",
      // `exhaustive-effect-dependencies` checks the dependencies against what the compiler memoizes; this one takes
      // every value computed in render for new on each, and asks for the useMemo the compiler makes needless.
      "react/exhaustive-deps": "off",
      // The compiler memoizes a context value built in render, as it does any other.
      "react/jsx-no-constructed-context-values": "off",
      "react/no-array-index-key": "error",
      "react/react-in-jsx-scope": "off",
      "unicorn/no-array-sort": "off",
      "unicorn/filename-case": ["error", { case: "kebabCase" }],
      "quack/no-useless-comments": "error",
      // These hold the architecture and the safety of the SQL: code that breaks them changes, or the config does, in
      // a commit the lint-config guard asks approval for.
      "quack/disable-directives": [
        "error",
        {
          never: [
            "quack/disable-directives",
            "quack/module-boundaries",
            "quack/test-placement",
            "quack/no-relative-imports",
            "quack/no-sql-unsafe",
            "eslint/no-restricted-imports",
          ],
        },
      ],
      // A `@ts-expect-error` says what it expects; `@ts-ignore` and `@ts-nocheck` never pass.
      "typescript/ban-ts-comment": [
        "error",
        { "ts-expect-error": "allow-with-description", "ts-ignore": true, "ts-nocheck": true },
      ],
      // Effect discriminates on `_tag`.
      "eslint/no-underscore-dangle": "off",
    },
    overrides: [
      {
        files: ["**/*.test.ts", "**/*.test.tsx"],
        rules: {
          // A helper or component used by one test or `describe` sits in it, next to what reads it.
          "unicorn/consistent-function-scoping": "off",
          // Key presses, focus moves, and requests happen in order; each step asserts on the one before.
          "eslint/no-await-in-loop": "off",
          // A test sizes the box it renders into with the numbers it asserts on.
          "shadcn/no-inline-styles": "off",
        },
      },
      {
        files: ["packages/contracts/src/**"],
        rules: {
          "eslint/no-restricted-imports": [
            "error",
            {
              patterns: [
                {
                  group: ["node:*", "@effect/platform-*", "@effect/platform-*/**", "@quack/**"],
                  message: "Contracts hold schemas and API definitions only.",
                },
              ],
            },
          ],
        },
      },
      {
        files: ["apps/*/src/**", "packages/*/src/**"],
        rules: { "quack/no-relative-imports": "error" },
      },
      {
        files: ["apps/server/src/**"],
        rules: { "quack/no-sql-unsafe": "error" },
      },
      {
        files: ["apps/server/src/**", "apps/web/src/**"],
        rules: { "quack/module-boundaries": "error" },
      },
      {
        files: ["apps/*/src/**", "packages/*/src/**"],
        rules: {
          "quack/test-placement": [
            "error",
            {
              allow: [
                // The Api, the MCP endpoint, mail's SMTP and the AI Client HttpClient, beside the index.ts of their
                // module, and the assembled Routes.
                "apps/server/src/modules/*/*.test.ts",
                "apps/server/src/server.test.ts",
                // Scripts beside the server.
                "apps/server/src/database/*.test.ts",
                "apps/server/src/dev/*.test.ts",
                // Pages, beside the index.ts of each feature, and the server-side boundaries.
                "apps/web/src/features/*/*.test.{ts,tsx}",
                "apps/web/src/lib/api-relay.test.ts",
                "apps/web/src/frame-ancestors.test.ts",
                "apps/web/src/routes-redirects.test.tsx",
                // A package, through its exports.
                "packages/contracts/src/api.test.ts",
                "packages/contracts/src/*/*-api.test.ts",
                "packages/effect-kysely/src/*.test.ts",
                "packages/effect-query/src/*.test.ts",
                "packages/emails/src/templates/*.test.ts",
                "packages/form/src/*.test.{ts,tsx}",
                "packages/ui-state/src/*.test.ts",
                "packages/ui/src/components/*.test.tsx",
                "packages/ui/src/data-table/*.test.{ts,tsx}",
                "packages/ui/src/styles/*.test.tsx",
                // Each rule, as the linter runs it.
                "packages/oxlint-plugin/src/rules/*.test.ts",
                // What the lint-config guard judges a change to loosen.
                "packages/checks/src/*.test.ts",
              ],
            },
          ],
        },
      },
      {
        // The Migrator reads a migration's id and name from its file name: <4-digit id>_<snake_case_name>.ts.
        files: ["apps/server/src/database/migrations/**"],
        rules: { "unicorn/filename-case": "off" },
      },
    ],
  },
});
