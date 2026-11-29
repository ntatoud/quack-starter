import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

import { configOf, isString } from "#/rule-config.ts";

interface Glossary {
  readonly avoided: readonly (readonly string[])[];
  readonly defined: readonly (readonly string[])[];
}

const cache = new Map<string, Glossary>();

function wordsOf(name: string): string[] {
  return name
    .replaceAll(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .replaceAll(/([A-Z]+)([A-Z][a-z])/gu, "$1 $2")
    .split(/[\s_$]+/u)
    .filter((word) => word !== "")
    .map((word) => word.toLowerCase());
}

function termWords(term: string): string[] {
  return term
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word !== "");
}

// A word one entry says to avoid can be a term another defines (Role avoids "profile", Profile is a term).
function avoidedTerms(path: string): Glossary {
  const cached = cache.get(path);

  if (cached !== undefined) return cached;
  const avoided: (readonly string[])[] = [];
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
}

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
function declares(node: ESTree.IdentifierName | ESTree.BindingIdentifier): boolean {
  const parent: Record<string, unknown> = { ...node.parent };
  const { type, id, key, params, computed } = parent;

  return (
    (NAMED_BY_ID.has(String(type)) && id === node) ||
    (NAMED_BY_KEY.has(String(type)) && key === node && computed !== true) ||
    (Array.isArray(params) && params.includes(node))
  );
}

function contains(haystack: readonly string[], needle: readonly string[]): boolean {
  return haystack.some((_word, index) =>
    needle.every((word, offset) => haystack[index + offset] === word),
  );
}

function withoutTerms(words: readonly string[], terms: readonly (readonly string[])[]): string[] {
  return words.filter((_word, index) =>
    terms.every(
      (term) =>
        term.length < 2 ||
        !term.some((_termWord, offset) =>
          term.every((word, at) => words[index - offset + at] === word),
        ),
    ),
  );
}

export const glossaryTerms = defineRule({
  create(context) {
    const glossary = configOf(context.options, "glossary");

    if (!isString(glossary)) return {};
    const { avoided, defined } = avoidedTerms(resolve(context.cwd, glossary));

    return {
      Identifier: (node): void => {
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
