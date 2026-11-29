import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

type Comment = ESTree.Comment;

// Read by tools, not by people.
const DIRECTIVE =
  /^(?:oxlint-|eslint-|eslint |prettier-ignore|@ts-|@vitest-|@jsx|@refresh|#__|@__|@effect-|biome-|istanbul |c8 |v8 |global )/u;

const NARRATION =
  /^(?:port\.|adapter\.|composition of|use cases? of|helper|wrapper|mirrors|this (?:function|component|hook|class|file|method|module|type|test)|here we|now we|we (?:now|then)|step \d+|first,|then,|finally,)/iu;

const CODE = [
  /^(?:import|export)\s.*\bfrom\s/u,
  /^(?:const|let|var)\s+[\w${}[\],\s]+=/u,
  /^(?:if|for|while|switch)\s*\(.*\)\s*\{?$/u,
  /^(?:return|await|yield|throw)\b.*;$/u,
  /^[\w$.]+\(.*\);?$/u,
  /;$/u,
  /^\}/u,
  /\{$/u,
];

// Words that say nothing a name would not: what is left of a comment without them must say something.
const FILLER = new Set(
  (
    "a an the of to in on for by with from as at and or nor is are was be been being it its this that these those " +
    "which what when where who whom how one each every all any some no not into onto than then there here do does " +
    "done has have had will would can could should may might must shall so such also only just very " +
    "value values function method class type interface variable constant helper wrapper object instance " +
    "return returns returned get gets set sets create creates make makes use uses used given new current number"
  ).split(" "),
);

function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;

  return word.replace(/(?<=\w{3})(?:es|s|ed|ing)$/u, "");
}

function wordsOf(text: string): string[] {
  return (text.match(/[A-Za-z]+/gu) ?? [])
    .flatMap((word) => word.split(/(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/u))
    .map((word) => word.toLowerCase());
}

function contentOf(comment: Comment): string[] {
  return comment.value
    .split("\n")
    .map((line) => line.replace(/^\s*\*?\s?/u, "").trim())
    .filter((line) => line !== "" && line !== "*");
}

/** Line comments on consecutive lines read as one. */
function groupsOf(comments: readonly Comment[], text: string): Comment[][] {
  const groups: Comment[][] = [];

  for (const comment of comments) {
    if (comment.type !== "Shebang") {
      const last = groups.at(-1)?.at(-1);

      const adjacent =
        last !== undefined &&
        last.type === "Line" &&
        comment.type === "Line" &&
        /^[^\S\n]*\n[^\S\n]*$/u.test(text.slice(last.end, comment.start));

      if (adjacent) groups.at(-1)?.push(comment);
      else groups.push([comment]);
    }
  }

  return groups;
}

/** The code a comment is about: the rest of its own line when it trails code, the next line of code otherwise. */
function describedCode(text: string, start: number, end: number): string {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const before = text.slice(lineStart, start).replaceAll(/[\s{]/gu, "");

  if (before !== "") return text.slice(lineStart, start);

  return text.slice(end).trimStart().split("\n")[0] ?? "";
}

/** Why a group of comment lines should go, if it should. */
function complaintAbout(prose: readonly string[], described: string): string | null {
  if (prose.some((line) => CODE.some((pattern) => pattern.test(line)))) {
    return "Commented-out code. Delete it: git keeps the history.";
  }

  if (NARRATION.test(prose[0] ?? "")) {
    return "The comment narrates what the code is. Delete it, or say why the code is the way it is.";
  }

  const named = new Set(wordsOf(described).map((word) => stem(word)));

  const said = wordsOf(prose.join(" "))
    .filter((word) => !FILLER.has(word))
    .map((word) => stem(word));

  const unnamed = said.filter((word) => !named.has(word)).length;

  if (said.length > 0 && unnamed <= Math.floor(said.length / 4)) {
    return "The comment restates the code next to it. Delete it, or say why the code is the way it is.";
  }

  return null;
}

/** Why the lines of a comment group, with the code they describe, should go, if they should. */
function messageOf(lines: readonly string[], described: string): string | null {
  const prose = lines.filter((line) => !line.startsWith("@"));

  if (prose.length === 0 || DIRECTIVE.test(lines[0] ?? "")) return null;

  return complaintAbout(prose, described);
}

export const noUselessComments = defineRule({
  create: (context) => ({
    Program: (): void => {
      const { sourceCode } = context;
      const { text } = sourceCode;

      for (const group of groupsOf(sourceCode.getAllComments(), text)) {
        const [first] = group;
        const last = group.at(-1);
        const lines: string[] = [];

        for (const comment of group) lines.push(...contentOf(comment));

        if (first !== undefined && last !== undefined) {
          const message = messageOf(lines, describedCode(text, first.start, last.end));

          if (message !== null) {
            context.report({
              loc: {
                end: sourceCode.getLoc(last).end,
                start: sourceCode.getLoc(first).start,
              },
              message,
            });
          }
        }
      }
    },
  }),
  meta: {
    docs: {
      description:
        "A comment says why, or what the code cannot show: not what the code or its names already say.",
    },
    type: "suggestion",
  },
});
