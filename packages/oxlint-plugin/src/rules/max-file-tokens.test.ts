import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { maxFileTokens as rule } from "#/rules/max-file-tokens.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

const filename = "/repo/apps/server/src/modules/todos/todos.ts";

const options = [{ max: 10 }];

new ConfiguredRuleTester().run("max-file-tokens", rule, {
  invalid: [
    {
      // 45 characters: 12 tokens.
      code: `export const a = 1;\nexport const b = 2;\n// ab`,
      errors: [
        { message: "About 12 tokens, over the 10-token budget. Split the file along a seam." },
      ],
      filename,
      options,
    },
  ],
  valid: [
    { code: `export const a = 1;`, filename, options },
    { code: `// ${"x".repeat(400)}`, filename },
  ],
});
