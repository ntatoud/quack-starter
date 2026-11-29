import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { brandedIds as rule } from "#/rules/branded-ids.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

const filename = "/repo/apps/server/src/modules/todos/todos.ts";

function bare(name: string, type: string): RuleTester.Error {
  return {
    message: `'${name}' is an ID typed as a bare ${type}. Give it a branded type.`,
  };
}

new ConfiguredRuleTester().run("branded-ids", rule, {
  invalid: [
    { code: `const find = (id: string) => id;`, errors: [bare("id", "string")], filename },
    {
      code: `const find = (userId: number) => userId;`,
      errors: [bare("userId", "number")],
      filename,
    },
    { code: `interface Todo { ownerId: string }`, errors: [bare("ownerId", "string")], filename },
    { code: `class Todo { todoId: string = ""; }`, errors: [bare("todoId", "string")], filename },
  ],
  valid: [
    { code: `const find = (id: TodoId) => id;`, filename },
    { code: `interface Todo { ownerId: UserId }`, filename },
    { code: `const title: string = "";`, filename },
  ],
});
