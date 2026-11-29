import { defineRule } from "vite-plus/lint/plugins";

import { configOf, isNumber } from "#/rule-config.ts";

// A rough count: the linter has no tokenizer of a model.
const CHARS_PER_TOKEN = 4;

export const maxFileTokens = defineRule({
  create(context) {
    const max = configOf(context.options, "max");

    if (!isNumber(max)) return {};

    return {
      Program: (): void => {
        const tokens = Math.ceil(context.sourceCode.text.length / CHARS_PER_TOKEN);

        if (tokens <= max) return;
        context.report({
          // On the first line: the whole file would print it all.
          loc: { end: { column: 0, line: 1 }, start: { column: 0, line: 1 } },
          message: `About ${tokens} tokens, over the ${max}-token budget. Split the file along a seam.`,
        });
      },
    };
  },
  meta: {
    docs: { description: "A file over the token budget splits along a seam." },
    schema: [
      {
        additionalProperties: false,
        properties: { max: { type: "integer" } },
        required: ["max"],
        type: "object",
      },
    ],
    type: "suggestion",
  },
});
