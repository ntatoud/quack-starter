import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { effectErrors as rule } from "#/rules/effect-errors.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

const filename = "/repo/apps/server/src/modules/todos/lib/todos.ts";

const thrown = {
  message: "Fail in the error channel: `Effect.fail(MyError.make({ ... }))`, never `throw`.",
};

const tried = {
  message:
    "Wrap non-Effect code in `Effect.try` or `Effect.tryPromise`, which put its failure in the error channel.",
};

new ConfiguredRuleTester().run("effect-errors", rule, {
  invalid: [
    { code: "const run = () => { throw new Error('no'); };", errors: [thrown], filename },
    { code: "try { parse(); } catch { recover(); }", errors: [tried], filename },
    { code: "try { parse(); } finally { close(); }", errors: [tried], filename },
  ],
  valid: [
    { code: "const run = Effect.fail(NotFound.make({ id }));", filename },
    {
      code: "const run = Effect.try({ try: () => parse(), catch: () => Bad.make({}) });",
      filename,
    },
  ],
});
