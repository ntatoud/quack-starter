import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { noPassThrough as rule } from "#/rules/no-pass-through.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

const filename = "/repo/apps/server/src/modules/todos/index.ts";

const PASS_THROUGH = {
  message:
    "This entry point only forwards another module. Import that module directly, or give this one behaviour of its own.",
};

new ConfiguredRuleTester().run("no-pass-through", rule, {
  invalid: [
    { code: `export * from "#/modules/users/index.ts";`, errors: [PASS_THROUGH], filename },
    {
      code: `export { Users } from "#/modules/users/index.ts";\nexport * from "@quack/contracts/todos/todo";`,
      errors: [PASS_THROUGH],
      filename,
    },
  ],
  valid: [
    { code: `export * from "#/modules/todos/lib/todos.ts";`, filename },
    { code: `export * from "./lib/todos.ts";`, filename },
    {
      code: `export * from "#/modules/users/index.ts";\nexport const own = 1;`,
      filename,
    },
    { code: ``, filename },
  ],
});
