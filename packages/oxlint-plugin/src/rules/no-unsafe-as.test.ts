import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { noUnsafeAs as rule } from "#/rules/no-unsafe-as.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

const filename = "/repo/apps/web/src/features/todos/queries.ts";

const error = {
  message:
    "Narrow the type instead of asserting it. Assertions are allowed only inside a generic function.",
};

new ConfiguredRuleTester().run("no-unsafe-as", rule, {
  invalid: [
    { code: "const id = value as string;", errors: [error], filename },
    { code: "const run = () => value as string;", errors: [error], filename },
    { code: "function run() { return value as string; }", errors: [error], filename },
    {
      code: "const run = <T,>(value: T) => value; const id = other as string;",
      errors: [error],
      filename,
    },
  ],
  valid: [
    { code: "const names = ['a'] as const;", filename },
    { code: "function run<T>(value: unknown) { return value as T; }", filename },
    {
      code: "const run = <T,>(value: unknown) => { const inner = () => value as T; return inner; };",
      filename,
    },
    { code: "const id = value satisfies string;", filename },
  ],
});
