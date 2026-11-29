import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { noOverloads as rule } from "#/rules/no-overloads.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

const filename = "/repo/apps/web/src/features/todos/queries.ts";

const error = {
  message:
    "Overload signatures are not checked against the implementation. Use one signature, or a union of inputs with a discriminant.",
};

new ConfiguredRuleTester().run("no-overloads", rule, {
  invalid: [
    {
      code: "function read(a: string): string;\nfunction read(a: number): number;\nfunction read(a: any) { return a; }",
      errors: [error, error],
      filename,
    },
    {
      code: "class Reader { read(a: string): string; read(a: any) { return a; } }",
      errors: [error],
      filename,
    },
  ],
  valid: [
    { code: "function read(a: string | number) { return a; }", filename },
    { code: "declare function read(a: string): string;", filename },
    { code: "class Reader { read(a: string | number) { return a; } }", filename },
  ],
});
