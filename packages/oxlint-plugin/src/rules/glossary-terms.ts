import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

type Options = readonly { readonly glossary: string }[];

interface Glossary {
  readonly avoided: readonly (readonly string[])[];
  readonly defined: readonly (readonly string[])[];
}

const cache = new Map<string, Glossary>();

const wordsOf = (name: string) =>
  name
    .replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .replaceAll(/([A-Z]+)([A-Z][a-z])/gu, "$1 $2")
    .split(/[\s_$]+/u)
    .filter((word) => word !== "")
    .map((word) => word.toLowerCase());

const termWords = (term: string) =>
  term
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word !== "");

// A word one entry says to avoid can be a term another defines (Role avoids "profile", Profile is a term).
const avoidedTerms = (path: string) => {
  const cached = cache.get(path);

  if (cached !== undefined) return cached;
  const avoided: string[][] = [];
  const defined = new Set<string>();

  for (const line of readFileSync(path, "utf8").split("\n")) {
    const { list, term } =
      /^(?:_Avoid_:\s*(?<list>.+)|\*\*(?<term>[^*]+)\*\*:)$/u.exec(line)?.groups ?? {};

    if (list !== undefined) avoided.push(...list.split(",").map(termWords));
    if (term !== undefined) defined.add(termWords(term).join(" "));
  }
  const glossary = {
    avoided: avoided.filter((term) => !defined.has(term.join(" "))),
    defined: [...defined].map((term) => term.split(" ")),
  };

  cache.set(path, glossary);

  return glossary;
};

const NAMED_BY_ID = new Set([
  "VariableDeclarator",
  "ClassDeclaration",
  "ClassExpression",
  "TSTypeAliasDeclaration",
  "TSInterfaceDeclaration",
  "TSEnumDeclaration",
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
]);

const NAMED_BY_KEY = new Set([
  "PropertyDefinition",
  "MethodDefinition",
  "TSPropertySignature",
  "TSMethodSignature",
]);

/** A name this code declares, not one it uses from a library, an import, or the wire. */
const declares = (node: ESTree.IdentifierName | ESTree.BindingIdentifier) => {
  const parent: Record<string, unknown> = { ...node.parent };
  const { type, id, key, params, computed } = parent;

  return (
    (NAMED_BY_ID.has(String(type)) && id === node) ||
    (NAMED_BY_KEY.has(String(type)) && key === node && computed !== true) ||
    (Array.isArray(params) && params.includes(node))
  );
};

const contains = (haystack: readonly string[], needle: readonly string[]) =>
  haystack.some((_, index) => needle.every((word, offset) => haystack[index + offset] === word));

const withoutTerms = (words: readonly string[], terms: readonly (readonly string[])[]) =>
  words.filter((_, index) =>
    terms.every(
      (term) =>
        term.length < 2 ||
        !term.some((_word, offset) =>
          term.every((word, at) => words[index - offset + at] === word),
        ),
    ),
  );

export const glossaryTerms = defineRule({
  create(context) {
    // The linter checks the options against `schema` before the rule runs.
    const glossary = (context.options as Options)[0]?.glossary;

    if (glossary === undefined) return {};
    const { avoided, defined } = avoidedTerms(resolve(context.cwd, glossary));

    return {
      Identifier: (node) => {
        if (!declares(node)) return;
        // "AI Client" is a term: the "client" in `aiClient` is not the avoided one.
        const words = withoutTerms(wordsOf(node.name), defined);
        const term = avoided.find((candidate) => contains(words, candidate));

        if (term === undefined) return;
        context.report({
          message: `'${node.name}' uses '${term.join(" ")}', which GLOSSARY.md says to avoid. Rename it with the glossary's term.`,
          node,
        });
      },
    };
  },
  meta: {
    docs: { description: "A name never uses a word the glossary says to avoid." },
    schema: [
      {
        additionalProperties: false,
        properties: { glossary: { type: "string" } },
        required: ["glossary"],
        type: "object",
      },
    ],
    type: "problem",
  },
});
