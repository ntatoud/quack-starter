import { defineRule } from "vite-plus/lint/plugins";

export const effectErrors = defineRule({
  create: (context) => ({
    ThrowStatement: (node) => {
      context.report({
        message: "Fail in the error channel: `Effect.fail(MyError.make({ ... }))`, never `throw`.",
        node,
      });
    },
    TryStatement: (node) => {
      context.report({
        message:
          "Wrap non-Effect code in `Effect.try` or `Effect.tryPromise`, which put its failure in the error channel.",
        node,
      });
    },
  }),
  meta: {
    docs: {
      description: "Ban `throw` and `try` in Effect code: failures go in the error channel.",
    },
    type: "problem",
  },
});
