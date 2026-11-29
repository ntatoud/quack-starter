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

const RUN_MESSAGE =
  "Run an Effect only in the program's entry points; a test runs it with `it.effect` of `@effect/vitest`.";

const DECODE_MESSAGE =
  "Decode only at an edge (HTTP, the database, the configuration): data inside the program is trusted.";

interface RestrictedGlobal {
  readonly message: string;
  readonly name: string;
}

interface RestrictedProperty {
  readonly message: string;
  readonly object: string;
  readonly property: string;
}

const serverGlobals: readonly RestrictedGlobal[] = [
  { message: "Use Effect's `Clock` and `DateTime`.", name: "Date" },
  { message: "Use Effect's `Clock` and `Schedule`.", name: "setTimeout" },
  { message: "Use Effect's `Clock` and `Schedule`.", name: "setInterval" },
  { message: "Use Effect's `Clock` and `Schedule`.", name: "setImmediate" },
  { message: "Log through Effect's logger.", name: "console" },
  {
    message: "Use Effect's `Random` and `effect/crypto`, or the service that owns it.",
    name: "crypto",
  },
  { message: "Use Effect's `HttpClient`.", name: "fetch" },
  { message: "Use Effect's `HttpClient`, and `URL` for a query.", name: "URLSearchParams" },
];

const serverProperties: readonly RestrictedProperty[] = [
  { message: "Use Effect's `Random`.", object: "Math", property: "random" },
  {
    message: "Read the configuration through Effect's `Config`, in the module that owns it.",
    object: "process",
    property: "env",
  },
  ...[
    "runCallback",
    "runCallbackWith",
    "runFork",
    "runForkWith",
    "runPromise",
    "runPromiseExit",
    "runPromiseExitWith",
    "runPromiseWith",
    "runSync",
    "runSyncExit",
    "runSyncExitWith",
    "runSyncWith",
  ].map((property) => ({ message: RUN_MESSAGE, object: "Effect", property })),
  ...["mock", "doMock"].map((property) => ({
    message: "A test swaps a service through its Layer.",
    object: "vi",
    property,
  })),
  ...[
    "decode",
    "decodeEffect",
    "decodeExit",
    "decodeOption",
    "decodePromise",
    "decodeResult",
    "decodeSync",
    "decodeUnknownEffect",
    "decodeUnknownExit",
    "decodeUnknownOption",
    "decodeUnknownPromise",
    "decodeUnknownResult",
    "decodeUnknownSync",
  ].map((property) => ({ message: DECODE_MESSAGE, object: "Schema", property })),
];

const CONFIRM_MESSAGE =
  "Ask with the confirmation dialog of ui-sdk, never the browser's `confirm()`.";

const STORAGE_MESSAGE = "Browser storage has no owner: ask for one before adding it.";

const FETCH_MESSAGE = "Call the API through the `ApiClient` of `lib/api.ts`.";

const webGlobals: readonly RestrictedGlobal[] = [
  { message: CONFIRM_MESSAGE, name: "confirm" },
  { message: STORAGE_MESSAGE, name: "localStorage" },
  { message: STORAGE_MESSAGE, name: "sessionStorage" },
  { message: FETCH_MESSAGE, name: "fetch" },
];

const webProperties: readonly RestrictedProperty[] = ["window", "globalThis"].flatMap((object) => [
  { message: CONFIRM_MESSAGE, object, property: "confirm" },
  { message: STORAGE_MESSAGE, object, property: "localStorage" },
  { message: STORAGE_MESSAGE, object, property: "sessionStorage" },
  { message: FETCH_MESSAGE, object, property: "fetch" },
]);

interface RestrictedImport {
  readonly message: string;
  readonly name: string;
}

const serverImports: readonly RestrictedImport[] = [
  ...["node:fs", "node:fs/promises", "fs", "fs/promises"].map((name) => ({
    message: "Use Effect's `FileSystem`.",
    name,
  })),
  ...["node:http", "node:https", "http", "https"].map((name) => ({
    message: "Use Effect's `HttpClient`, and the `HttpServer` of Effect to serve.",
    name,
  })),
  ...["node:child_process", "child_process"].map((name) => ({
    message: "Run a process with Effect's `ChildProcess`.",
    name,
  })),
  ...["node:crypto", "crypto"].map((name) => ({
    message: "Use `effect/crypto`, or the service that owns it.",
    name,
  })),
];

// An owner of one of these is allowed it by an override, which replaces the whole rule for its files.
function serverPropertiesExcept(
  banned: (item: RestrictedProperty) => boolean,
): readonly RestrictedProperty[] {
  return serverProperties.filter((item) => !banned(item));
}

export default defineConfig({
  fmt: {
    ignorePatterns: GENERATED,
    sortPackageJson: {},
  },
  lint: {
    categories: {
      correctness: "error",
      nursery: "error",
      pedantic: "error",
      perf: "error",
      restriction: "error",
      style: "error",
      suspicious: "error",
    },
    ignorePatterns: GENERATED,
    jsPlugins: ["@shadcn/lint", "@quack/oxlint-plugin", ...antiSlop.jsPlugins],
    // A warning that nothing fails is never fixed: any warning fails the run, and so does a stale `oxlint-disable`.
    options: { denyWarnings: true, reportUnusedDisableDirectives: "error", typeAware: true },
    overrides: [
      {
        files: ["**/*.test.ts", "**/*.test.tsx"],
        rules: {
          // Key presses, focus moves, and requests happen in order; each step asserts on the one before.
          "eslint/no-await-in-loop": "off",
          // A test sizes the box it renders into with the numbers it asserts on.
          "shadcn/no-inline-styles": "off",
          // A helper or component used by one test or `describe` sits in it, next to what reads it.
          "unicorn/consistent-function-scoping": "off",
          // A test registers what it runs inside a hook or a test, never at the top level.
          "vitest/require-hook": "error",
        },
      },
      {
        // `ui-sdk` components pass their props through to the parts they compose.
        files: ["packages/ui/**"],
        rules: { "react/jsx-props-no-spreading": "off" },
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
        rules: {
          "eslint/no-restricted-globals": ["error", ...serverGlobals],
          "eslint/no-restricted-imports": ["error", { paths: serverImports }],
          "eslint/no-restricted-properties": ["error", ...serverProperties],
          "quack/effect-errors": "error",
          "quack/no-sql-unsafe": "error",
        },
      },
      {
        // The program's entry point: `NodeHttpServer` takes the `createServer` of Node.
        files: ["apps/server/src/server.ts"],
        rules: {
          "eslint/no-restricted-imports": [
            "error",
            { paths: serverImports.filter((item) => !["node:http", "http"].includes(item.name)) },
          ],
        },
      },
      {
        // Node's `lookup` option takes a callback, and the one place this module speaks it runs the Effect that
        // resolves the host there.
        files: ["apps/server/src/modules/ai-clients/lib/ai-client-http-client.ts"],
        rules: {
          "eslint/no-restricted-properties": [
            "error",
            ...serverPropertiesExcept((item) => item.property === "runFork"),
          ],
        },
      },
      {
        // The entry point of the tests: vitest runs `setup` as a promise, outside any Effect.
        files: ["apps/server/src/modules/testing/lib/global-setup.ts"],
        rules: {
          "eslint/no-restricted-properties": [
            "error",
            ...serverPropertiesExcept((item) => item.property === "runPromise"),
          ],
        },
      },
      {
        // These decode what comes from outside: the document an AI Client serves, and what the global setup of the
        // tests injects.
        files: [
          "apps/server/src/modules/ai-clients/lib/ai-client-documents.ts",
          "apps/server/src/modules/ai-clients/lib/ai-client.ts",
          "apps/server/src/modules/testing/lib/test-database.ts",
        ],
        rules: {
          "eslint/no-restricted-properties": [
            "error",
            ...serverPropertiesExcept((item) => item.object === "Schema"),
          ],
        },
      },
      {
        files: ["apps/web/src/**"],
        rules: {
          "eslint/no-restricted-globals": ["error", ...webGlobals],
          "eslint/no-restricted-properties": ["error", ...webProperties],
        },
      },
      {
        // The relay forwards the request it got, as it got it, to the server: the API client builds its own.
        files: ["apps/web/src/lib/api-relay.ts"],
        rules: {
          "eslint/no-restricted-globals": [
            "error",
            ...webGlobals.filter(({ name }) => name !== "fetch"),
          ],
          "eslint/no-restricted-properties": [
            "error",
            ...webProperties.filter((item) => item.property !== "fetch"),
          ],
        },
      },
      {
        files: ["apps/server/src/**", "apps/web/src/**"],
        rules: { "quack/module-boundaries": "error" },
      },
      {
        files: ["apps/server/src/modules/*/index.ts", "apps/web/src/features/*/index.{ts,tsx}"],
        rules: { "quack/no-pass-through": "error" },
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
    // No `react-perf`: the React Compiler memoizes what its rules ask to memoize by hand.
    plugins: [
      "eslint",
      "oxc",
      "react",
      "unicorn",
      "typescript",
      "import",
      "jsdoc",
      "promise",
      "node",
      "jsx-a11y",
      "vitest",
    ],
    rules: {
      ...antiSlop.rules,
      // This repo does not justify each type assertion in a `SAFETY:` comment.
      "anti-slop/require-safety-comment-for-type-assertion": "off",
      // A sentence that wraps goes on in a lowercase line: only the first line of a block of `//` comments starts one.
      "eslint/capitalized-comments": ["error", "always", { ignoreConsecutiveComments: true }],
      // A guard on one line, `if (done) return;`, reads better than its three-line block.
      "eslint/curly": "off",
      // Agrees with `react/function-component-definition`.
      "eslint/func-style": ["error", "declaration"],
      // Effect's API is capitalized namespace functions: `Schema.Struct`, `Context.Service`.
      "eslint/new-cap": ["error", { properties: false }],
      // Agrees with `import/consistent-type-specifier-style`.
      "eslint/no-duplicate-imports": ["error", { allowSeparateTypeImports: true }],
      "eslint/no-redeclare": "off",
      // TypeScript checks both. `no-redeclare` also fires on a value and a type sharing a name, Effect's `Schema` idiom.
      "eslint/no-undef": "off",
      // Effect discriminates on `_tag`.
      "eslint/no-underscore-dangle": "off",
      "eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      // With "always", `sort-vars` sorts a scope's one `const` by name, so a declarator could use one declared after it.
      "eslint/one-var": ["error", "never"],
      // It orders import declarations by the first name each imports, where this repo groups them by source, and it
      // cannot fix that order.
      "eslint/sort-imports": "off",
      // One export statement per file leaves no place for the JSDoc of each exported function.
      "import/group-exports": "off",
      // Contradict `import/no-default-export`.
      "import/no-named-export": "off",
      "import/prefer-default-export": "off",
      // Types live in TypeScript, and the name of a parameter says what it is.
      "jsdoc/require-param": "off",
      "jsdoc/require-returns": "off",
      // A function that returns a Promise fails `typescript/promise-function-async` unless it is `async`, and a
      // `.then` chain fails `promise/prefer-await-to-then`.
      "oxc/no-async-await": "off",
      // `prefer-optional-chain` asks for what it bans. It guards against engines older than the ES target.
      "oxc/no-optional-chaining": "off",
      // Copying an object with one field changed is `{ ...object, field }`, which it bans, or `Object.assign`, which
      // `prefer-object-spread` bans. It guards against engines older than the ES target.
      "oxc/no-rest-spread-properties": "off",
      "quack/branded-ids": "error",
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
      "quack/glossary-terms": ["error", { glossary: "GLOSSARY.md" }],
      "quack/max-file-tokens": ["error", { max: 5000 }],
      "quack/no-overloads": "error",
      "quack/no-pick-intersections": "error",
      "quack/no-unsafe-as": "error",
      "quack/no-useless-comments": "error",
      // The web app compiles with the React Compiler, and these rules are its diagnostics: `correctness` holds only
      // some of them. The restriction ones report code the compiler gives up on, which then runs without memoization.
      "react/capitalized-calls": "error",
      // `exhaustive-effect-dependencies` checks the dependencies against what the compiler memoizes; this one takes
      // every value computed in render for new on each, and asks for the useMemo the compiler makes needless.
      "react/exhaustive-deps": "off",
      "react/exhaustive-effect-dependencies": "error",
      // A component of `@quack/ui` takes `className`, which composes its classes with the caller's.
      "react/forbid-component-props": "off",
      "react/hooks": "error",
      "react/invariant": "error",
      "react/jsx-filename-extension": ["error", { extensions: [".tsx"] }],
      // The compiler memoizes a context value built in render, as it does any other.
      "react/jsx-no-constructed-context-values": "off",
      "react/memo-dependencies": "error",
      "react/no-array-index-key": "error",
      "react/no-deriving-state-in-effects": "error",
      "react/react-in-jsx-scope": "off",
      "react/rule-suppression": "error",
      "react/syntax": "error",
      "react/todo": "error",
      "react/unsupported-syntax": "error",
      "shadcn/no-inline-styles": "error",
      "shadcn/no-raw-colors": "error",
      "shadcn/no-unknown-classes": "error",
      "shadcn/require-static-classes": "error",
      // A `@ts-expect-error` says what it expects; `@ts-ignore` and `@ts-nocheck` never pass.
      "typescript/ban-ts-comment": [
        "error",
        { "ts-expect-error": "allow-with-description", "ts-ignore": true, "ts-nocheck": true },
      ],
      "typescript/no-explicit-any": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/no-unnecessary-condition": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-return": "error",
      // Effect's values are immutable, but their interfaces declare `pipe` as a method and carry internals the rule
      // reads as mutable; React's events and nodes, and the `it` of `@effect/vitest`, come as their library makes
      // them; `Uint8Array` has no readonly form.
      "typescript/prefer-readonly-parameter-types": [
        "error",
        {
          allow: [
            { from: "lib", name: ["Uint8Array"] },
            { from: "package", name: ["Methods", "MethodsNonLive"], package: "@effect/vitest" },
            {
              from: "package",
              name: [
                "Constraint",
                "DateTime",
                "Duration",
                "Effect",
                "Exit",
                "HttpClientRequest",
                "HttpClientResponse",
                "HttpServerRequest",
                "HttpServerResponse",
                "Layer",
                "Option",
                "SqlError",
                "Stream",
                "Utc",
                "Zoned",
              ],
              package: "effect",
            },
            {
              from: "package",
              name: [
                "ChangeEvent",
                "ClipboardEvent",
                "DragEvent",
                "KeyboardEvent",
                "MouseEvent",
                "ReactNode",
              ],
              package: "react",
            },
            { from: "package", name: ["TestProject"], package: "vitest" },
          ],
          treatMethodsAsReadonly: true,
        },
      ],
      // Beside `promise-function-async` and `require-await`, the other options leave only a needless variable.
      "typescript/return-await": ["error", "always"],
      "typescript/strict-boolean-expressions": "error",
      "typescript/switch-exhaustiveness-check": "error",
      "unicorn/filename-case": ["error", { case: "kebabCase" }],
      "unicorn/no-array-sort": "off",
      // Postgres and JSON need `null`, which stays apart from no value; code that means "nothing here" uses
      // `undefined` or `Option`.
      "unicorn/no-null": "off",
      // Fires on Effect's `Schema.TaggedError<Self>()(...)` class factory.
      "unicorn/throw-new-error": "off",
      // `@effect/vitest` exports `it`, with `it.effect`, and no `test`.
      "vitest/consistent-test-it": ["error", { fn: "it", withinDescribe: "it" }],
      "vitest/max-nested-describe": ["error", { max: 0 }],
      "vitest/no-hooks": ["error", { allow: [] }],
      // Contradicts `vitest/prefer-importing-vitest-globals`, and `@effect/vitest` must be imported.
      "vitest/no-importing-vitest-globals": "off",
      "vitest/no-standalone-expect": [
        "error",
        { additionalTestBlockFunctions: ["it.effect", "it.effect.each", "it.live", "it.prop"] },
      ],
      // It contradicts `vitest/prefer-called-once`, each flagging the other's form.
      "vitest/prefer-called-times": "off",
      // Contradict `vitest/prefer-strict-boolean-matchers`, whose matcher fails on a value that is only truthy.
      "vitest/prefer-to-be-falsy": "off",
      "vitest/prefer-to-be-truthy": "off",
      // It flags every top-level statement, which a program entry or a script needs: on in tests only, below.
      "vitest/require-hook": "off",
      // Contradicts the `describe` ban, `vitest/max-nested-describe` at 0.
      "vitest/require-top-level-describe": "off",
    },
    settings: {
      shadcn: {
        componentImports: ["^@quack/ui/data-table$"],
        themeImports: ["^@quack/ui/", "^@quack/brand/"],
        ui: "@quack/ui/components",
      },
    },
  },
  staged: {
    // In order, so lint reads the formatted file. Lint runs through the ratchet, against lint-baseline.json.
    "*": [
      "vp fmt --no-error-on-unmatched-pattern",
      "node packages/checks/src/lint-ratchet-main.ts",
    ],
  },
});
