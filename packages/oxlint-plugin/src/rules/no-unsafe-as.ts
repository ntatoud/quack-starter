import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

function isConst(node: ESTree.TSAsExpression | ESTree.TSTypeAssertion): boolean {
  return (
    node.typeAnnotation.type === "TSTypeReference" &&
    node.typeAnnotation.typeName.type === "Identifier" &&
    node.typeAnnotation.typeName.name === "const"
  );
}

const functions = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

// A generic function is where a type the compiler cannot follow is the caller's to choose.
function insideGeneric(node: ESTree.Node): boolean {
  for (let current = node.parent; current; current = current.parent) {
    if (
      functions.has(current.type) &&
      "typeParameters" in current &&
      (current.typeParameters?.params.length ?? 0) > 0
    ) {
      return true;
    }
  }

  return false;
}

export const noUnsafeAs = defineRule({
  create: (context) => {
    function check(node: ESTree.TSAsExpression | ESTree.TSTypeAssertion): void {
      if (!isConst(node) && !insideGeneric(node)) {
        context.report({
          message:
            "Narrow the type instead of asserting it. Assertions are allowed only inside a generic function.",
          node,
        });
      }
    }

    return { TSAsExpression: check, TSTypeAssertion: check };
  },
  meta: {
    docs: {
      description: "Ban type assertions outside a generic function, except `as const`.",
    },
    type: "problem",
  },
});
