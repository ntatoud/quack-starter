import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { disableDirectives as rule } from "#/rules/disable-directives.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

const filename = "/repo/packages/ui/src/button.tsx";

const options = [
  {
    never: ["quack/module-boundaries", "quack/disable-directives", "eslint/no-restricted-imports"],
  },
];

const ONE_LINE = {
  message:
    "Disable a rule on one line only, with `oxlint-disable-next-line <rule> -- <why>`: a block or a whole file hides what lands in it later.",
};

const NO_RULE = {
  message: "Name the rules to disable: a directive with none disables every rule.",
};

const NO_REASON = { message: "Say why after ` -- `: the reason is what a reviewer judges." };

function forbidden(rules: string): RuleTester.Error {
  return {
    message: `${rules} cannot be disabled: change the code, or the rule's options in vite.config.ts.`,
  };
}

new ConfiguredRuleTester().run("disable-directives", rule, {
  invalid: [
    {
      code: `/* oxlint-disable no-console */\nconst x = 1;`,
      errors: [ONE_LINE],
      filename,
      options,
    },
    {
      code: `/* eslint-disable no-console -- the whole file prints */\nconst x = 1;`,
      errors: [ONE_LINE],
      filename,
      options,
    },
    { code: `/* oxlint-enable no-console */\nconst x = 1;`, errors: [ONE_LINE], filename, options },
    { code: `// oxlint-disable-next-line\nconst x = 1;`, errors: [NO_RULE], filename, options },
    {
      code: `// oxlint-disable-next-line -- because\nconst x = 1;`,
      errors: [NO_RULE],
      filename,
      options,
    },
    {
      code: `// oxlint-disable-next-line no-console\nconsole.log(1);`,
      errors: [NO_REASON],
      filename,
      options,
    },
    {
      code: `// oxlint-disable-next-line no-console --\nconsole.log(1);`,
      errors: [NO_REASON],
      filename,
      options,
    },
    {
      code: `// oxlint-disable-next-line quack/module-boundaries -- it is quicker\nimport x from "a";`,
      errors: [forbidden("quack/module-boundaries")],
      filename,
      options,
    },
    {
      code: `const x = 1; // oxlint-disable-line no-console, quack/disable-directives -- quiet`,
      errors: [forbidden("quack/disable-directives")],
      filename,
      options,
    },
    {
      code: `// oxlint-disable-next-line no-restricted-imports -- needed\nimport x from "a";`,
      errors: [forbidden("no-restricted-imports")],
      filename,
      options,
    },
  ],
  valid: [
    {
      code: `// oxlint-disable-next-line no-console -- the CLI prints to stdout\nconsole.log(1);`,
      filename,
      options,
    },
    {
      code: `console.log(1); // eslint-disable-line no-console, no-debugger -- the CLI prints`,
      filename,
      options,
    },
    {
      code: `/* oxlint-disable-next-line no-console -- the CLI prints */\nconsole.log(1);`,
      filename,
      options,
    },
    // A comment that only mentions a directive is prose.
    { code: `// Never write oxlint-disable here.\nconst x = 1;`, filename, options },
    { code: `// oxlint-disabled is not a directive\nconst x = 1;`, filename, options },
  ],
});
