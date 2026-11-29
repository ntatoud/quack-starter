import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

function isKey(key: ESTree.Node, computed: boolean, names: readonly string[]): boolean {
  if (computed) return key.type === "Literal" && names.some((name) => name === key.value);

  return key.type === "Identifier" && names.includes(key.name);
}

// Kysely's `sql.raw` and `sql.lit` write their argument into the SQL text, unescaped and unbound.
const raw = ["raw", "lit"];

// The Kysely of Effect runs the text Kysely compiled, whose values are all bound parameters.
function mayRunUnsafe(filename: string): boolean {
  return (
    /\/src\/database\/migrations\//u.test(filename) ||
    filename.endsWith("/packages/effect-kysely/src/kysely.ts")
  );
}

export const noSqlUnsafe = defineRule({
  create: (context) => {
    const unsafeAllowed = mayRunUnsafe(context.filename.replaceAll("\\", "/"));
    // `sql`, and any name Kysely's `sql` is imported under.
    const kyselySql = new Set(["sql"]);

    function isKyselySql(node: ESTree.Node | null): boolean {
      return node?.type === "Identifier" && kyselySql.has(node.name);
    }

    function reportUnsafe(node: ESTree.Node): void {
      if (unsafeAllowed) return;

      context.report({
        message:
          "sql.unsafe sends its text unescaped. Write a sql`...` template, whose values are bound parameters; only a migration, in database/migrations/, may use sql.unsafe.",
        node,
      });
    }

    function reportRaw(node: ESTree.Node): void {
      context.report({
        message:
          "sql.raw and sql.lit write their value into the SQL text. Interpolate it in Kysely's sql`...`, which binds it as a parameter, or use sql.ref for a column.",
        node,
      });
    }

    return {
      ImportDeclaration: (node): void => {
        if (node.source.value !== "kysely") return;

        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportSpecifier" && isKey(specifier.imported, false, ["sql"])) {
            kyselySql.add(specifier.local.name);
          }
        }
      },
      MemberExpression: (node): void => {
        if (isKey(node.property, node.computed, ["unsafe"])) reportUnsafe(node);

        if (isKyselySql(node.object) && isKey(node.property, node.computed, raw)) reportRaw(node);
      },
      ObjectPattern: (node): void => {
        for (const property of node.properties) {
          if (property.type === "Property" && isKey(property.key, property.computed, ["unsafe"])) {
            reportUnsafe(property);
          }
        }
      },
      VariableDeclarator: (node): void => {
        if (node.id.type !== "ObjectPattern" || !isKyselySql(node.init)) return;

        for (const property of node.id.properties) {
          if (property.type === "Property" && isKey(property.key, property.computed, raw)) {
            reportRaw(property);
          }
        }
      },
    };
  },
  meta: {
    docs: {
      description:
        "Keep sql.unsafe, which sends its text unescaped, to the migrations and the executor of @quack/effect-kysely; ban Kysely's sql.raw and sql.lit everywhere.",
    },
    type: "problem",
  },
});
