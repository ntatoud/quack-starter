import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { glossaryTerms as rule } from "#/rules/glossary-terms.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

const cwd = mkdtempSync(join(tmpdir(), "glossary-terms-"));

writeFileSync(
  join(cwd, "GLOSSARY.md"),
  "**User**:\nA person.\n_Avoid_: Account, logged-in user\n\n**Todo**:\nA task.\n_Avoid_: Task\n\n**Profile**:\nWhat a User tells.\n\n**AI Client**:\nAn application.\n\n**Role**:\nWhat a User may do.\n_Avoid_: Group, profile, client\n",
);

const filename = join(cwd, "apps/server/src/modules/todos/todos.ts");
const options = [{ glossary: "GLOSSARY.md" }];

function avoided(name: string, term: string): RuleTester.Error {
  return {
    message: `'${name}' uses '${term}', which GLOSSARY.md says to avoid. Rename it with the glossary's term.`,
  };
}

new ConfiguredRuleTester({ cwd }).run("glossary-terms", rule, {
  invalid: [
    { code: `const account = 1;`, errors: [avoided("account", "account")], filename, options },
    { code: `const httpClient = 1;`, errors: [avoided("httpClient", "client")], filename, options },
    {
      code: `const createTask = 1;`,
      errors: [avoided("createTask", "task")],
      filename,
      options,
    },
    {
      code: `const group = (task: number) => task;`,
      errors: [avoided("group", "group"), avoided("task", "task")],
      filename,
      options,
    },
    {
      code: `const LOGGED_IN_USER = 1;`,
      errors: [avoided("LOGGED_IN_USER", "logged in user")],
      filename,
      options,
    },
  ],
  valid: [
    { code: `const user = 1;`, filename, options },
    { code: `const taskless = 1;`, filename, options },
    { code: `const account = 1;`, filename },
    // Used, not declared: the name comes from elsewhere.
    {
      code: `import { account } from "lib";\nuse(account);\nuse({ account: 1 });`,
      filename,
      options,
    },
    // A term the glossary defines, though another entry says to avoid the word.
    { code: `const profile = 1;`, filename, options },
    // "AI Client" is a term of its own.
    { code: `const aiClientId = 1;\nconst AiClient = 2;`, filename, options },
  ],
});
