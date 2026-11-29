import type { ESTree, Visitor } from "vite-plus/lint/plugins";

function isString(value: unknown): value is string {
  return typeof value === "string";
}

/** Of a template literal, only the text before the first `${}` is known. */
function specifierOf(source: Node | null): string | undefined {
  if (source === null) return undefined;

  if (source.type === "Literal" && isString(source.value)) return source.value;

  if (source.type === "TemplateLiteral") return source.quasis[0]?.value.cooked ?? undefined;

  return undefined;
}

export type Node = ESTree.Node;

export function forEachImport(visit: (specifier: string, node: Node) => void): Visitor {
  function check(node: Node, source: Node | null): void {
    const specifier = specifierOf(source);

    if (specifier !== undefined) visit(specifier, source ?? node);
  }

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
}

export function isRelative(specifier: string): boolean {
  return (
    specifier === "." ||
    specifier === ".." ||
    specifier.startsWith("./") ||
    specifier.startsWith("../")
  );
}
