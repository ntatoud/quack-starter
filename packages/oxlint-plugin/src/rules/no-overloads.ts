import { defineRule } from "vite-plus/lint/plugins";

const message =
  "Overload signatures are not checked against the implementation. Use one signature, or a union of inputs with a discriminant.";

export const noOverloads = defineRule({
  create: (context) => ({
    TSDeclareFunction: (node): void => {
      if (!node.declare) context.report({ message, node });
    },
    TSEmptyBodyFunctionExpression: (node): void => {
      if (node.parent.type === "MethodDefinition") context.report({ message, node: node.parent });
    },
  }),
  meta: {
    docs: { description: "Ban overload signatures of functions and methods." },
    type: "problem",
  },
});
