import type { ESTree, Visitor } from "vite-plus/lint/plugins";

const isString = (value: unknown): value is string => typeof value === "string";

/** Of a template literal, only the text before the first `${}` is known. */
const specifierOf = (source: Node | null): string | undefined => {
  if (source === null) return undefined;

  if (source.type === "Literal") {
    return isString(source.value) ? source.value : undefined;
  }

  if (source.type === "TemplateLiteral") return source.quasis[0]?.value.cooked ?? undefined;

  return undefined;
};

export type Node = ESTree.Node;

export const forEachImport = (visit: (specifier: string, node: Node) => void): Visitor => {
  const check = (node: Node, source: Node | null) => {
    const specifier = specifierOf(source);

    if (specifier !== undefined) visit(specifier, source ?? node);
  };

  return {
    ExportAllDeclaration: (node) => {
      check(node, node.source);
    },
    ExportNamedDeclaration: (node) => {
      check(node, node.source);
    },
    ImportDeclaration: (node) => {
      check(node, node.source);
    },
    ImportExpression: (node) => {
      check(node, node.source);
    },
    TSImportType: (node) => {
      check(node, node.source);
    },
  };
};

export const isRelative = (specifier: string): boolean =>
  specifier === "." ||
  specifier === ".." ||
  specifier.startsWith("./") ||
  specifier.startsWith("../");
