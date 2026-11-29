import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

const ID = /^(?:id|.+Id)$/u;

const BARE = { TSNumberKeyword: "number", TSStringKeyword: "string" } as const;

function bareTypeOf(
  annotation: ESTree.TSTypeAnnotation | null | undefined,
): (typeof BARE)[keyof typeof BARE] | undefined {
  const type = annotation?.typeAnnotation.type;

  if (type === "TSNumberKeyword" || type === "TSStringKeyword") return BARE[type];

  return undefined;
}

export const brandedIds = defineRule({
  create(context) {
    function check(
      node: ESTree.Node,
      name: string,
      annotation: ESTree.TSTypeAnnotation | null | undefined,
    ): void {
      const type = bareTypeOf(annotation);

      if (type === undefined || !ID.test(name)) return;
      context.report({
        message: `'${name}' is an ID typed as a bare ${type}. Give it a branded type.`,
        node,
      });
    }

    return {
      Identifier: (node): void => {
        check(node, node.name, node.typeAnnotation);
      },
      PropertyDefinition: (node): void => {
        if (node.key.type === "Identifier") check(node, node.key.name, node.typeAnnotation);
      },
      TSPropertySignature: (node): void => {
        if (node.key.type === "Identifier") check(node, node.key.name, node.typeAnnotation);
      },
    };
  },
  meta: {
    docs: { description: "An ID is a branded type, never a bare string or number." },
    type: "problem",
  },
});
