import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

const ID = /^(?:id|.+Id)$/u;

const BARE = { TSNumberKeyword: "number", TSStringKeyword: "string" } as const;

const bareTypeOf = (annotation: ESTree.TSTypeAnnotation | null | undefined) => {
  const type = annotation?.typeAnnotation.type;

  return type === "TSNumberKeyword" || type === "TSStringKeyword" ? BARE[type] : undefined;
};

export const brandedIds = defineRule({
  create(context) {
    const check = (
      node: ESTree.Node,
      name: string,
      annotation: ESTree.TSTypeAnnotation | null | undefined,
    ) => {
      const type = bareTypeOf(annotation);

      if (type === undefined || !ID.test(name)) return;
      context.report({
        message: `'${name}' is an ID typed as a bare ${type}. Give it a branded type.`,
        node,
      });
    };

    return {
      Identifier: (node) => {
        check(node, node.name, node.typeAnnotation);
      },
      PropertyDefinition: (node) => {
        if (node.key.type === "Identifier") check(node, node.key.name, node.typeAnnotation);
      },
      TSPropertySignature: (node) => {
        if (node.key.type === "Identifier") check(node, node.key.name, node.typeAnnotation);
      },
    };
  },
  meta: {
    docs: { description: "An ID is a branded type, never a bare string or number." },
    type: "problem",
  },
});
