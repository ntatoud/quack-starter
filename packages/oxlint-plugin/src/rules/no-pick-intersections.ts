import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

const utilities = new Set(["Pick", "Omit"]);

/** A `Pick` or an `Omit`, named by an identifier. */
interface UtilityReference extends ESTree.TSTypeReference {
  readonly typeName: ESTree.IdentifierReference;
}

function isUtility(member: ESTree.TSType): member is UtilityReference {
  return (
    member.type === "TSTypeReference" &&
    member.typeName.type === "Identifier" &&
    utilities.has(member.typeName.name) &&
    member.typeArguments != null
  );
}

function declarationOf(statement: ESTree.Node): ESTree.Node | null {
  if (statement.type === "ExportNamedDeclaration") return statement.declaration;

  return statement;
}

function unionAliases(program: ESTree.Program): Set<string> {
  const names = new Set<string>();

  for (const statement of program.body) {
    const declaration = declarationOf(statement);

    if (
      declaration?.type === "TSTypeAliasDeclaration" &&
      declaration.typeAnnotation.type === "TSUnionType"
    ) {
      names.add(declaration.id.name);
    }
  }

  return names;
}

function typeParameterNames(node: ESTree.Node): Set<string> {
  const names = new Set<string>();

  for (let scope: ESTree.Node | null | undefined = node; scope; scope = scope.parent) {
    if ("typeParameters" in scope) {
      for (const param of scope.typeParameters?.params ?? []) names.add(param.name.name);
    }
  }

  return names;
}

// A union or a type parameter has no interface to extend.
function isConcrete(pick: ESTree.TSTypeReference, open: ReadonlySet<string>): boolean {
  const [base] = pick.typeArguments?.params ?? [];

  return (
    base?.type === "TSTypeReference" &&
    base.typeArguments == null &&
    !(base.typeName.type === "Identifier" && open.has(base.typeName.name))
  );
}

export const noPickIntersections = defineRule({
  create: (context) => {
    let unions = new Set<string>();

    return {
      Program: (program): void => {
        unions = unionAliases(program);
      },
      TSTypeAliasDeclaration: (node): void => {
        if (node.typeAnnotation.type !== "TSIntersectionType") return;

        const { types } = node.typeAnnotation;
        const picks = types.filter((member) => isUtility(member));
        const open = new Set([...typeParameterNames(node), ...unions]);
        const ownMembers = types.some((member) => member.type === "TSTypeLiteral");
        const [first] = picks;

        if (first && ownMembers && picks.every((pick) => isConcrete(pick, open))) {
          context.report({
            message: `Write \`interface ${node.id.name} extends ${first.typeName.name}<…> { … }\` instead of an intersection: in an interface a member that clashes with a picked key is a compile error, where an intersection quietly makes it \`never\`.`,
            node,
          });
        }
      },
    };
  },
  meta: {
    docs: { description: "Ban an intersection of a `Pick` or `Omit` with own members." },
    type: "problem",
  },
});
