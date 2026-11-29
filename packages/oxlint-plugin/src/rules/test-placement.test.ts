import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { testPlacement as rule } from "#/rules/test-placement.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

// A worktree sits in a dot folder, which `**` would not cross: the globs are relative to the linter's cwd.
const cwd = "/home/.worktrees/repo";

const options = [
  { allow: ["apps/server/src/modules/*/*.test.ts", "apps/web/src/*.test.{ts,tsx}"] },
];

const code = `it("works", () => {});`;

const OUTSIDE = {
  message:
    "A test sits only at a tested interface, and this path is none: test it through its module's index.ts, or its package's exports.",
};

new ConfiguredRuleTester({ cwd }).run("test-placement", rule, {
  invalid: [
    {
      code,
      errors: [OUTSIDE],
      filename: `${cwd}/apps/server/src/modules/todos/lib/todos.test.ts`,
      options,
    },
    {
      code,
      errors: [OUTSIDE],
      filename: `${cwd}/apps/web/src/features/todos/todos-list.test.tsx`,
      options,
    },
    { code, errors: [OUTSIDE], filename: `${cwd}/apps/server/src/server.test.ts` },
  ],
  valid: [
    { code, filename: `${cwd}/apps/server/src/modules/todos/todos.test.ts`, options },
    { code, filename: `${cwd}/apps/web/src/routes-redirects.test.tsx`, options },
    { code, filename: `${cwd}/apps/server/src/modules/todos/lib/todos.ts`, options },
  ],
});
