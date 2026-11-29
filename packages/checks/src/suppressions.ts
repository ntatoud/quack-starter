import { matchesGlob } from "node:path/posix";

// A directive opens its comment; prose that names one is no directive.
const SUPPRESSION =
  /(?:\/\/|\/\*+|^\s*\*)\s*(?:(?:oxlint|eslint)-(?:disable|enable)|@ts-(?:ignore|nocheck|expect-error)\b|fallow-ignore|@expected-unused\b)/u;

// A type test expects a compile error on purpose; anywhere else `@ts-expect-error` hides one.
const TYPE_TEST = /\.test\.tsx?$/u;

// Only code runs a directive; docs and skills quote them.
const CODE = /\.[cm]?[jt]sx?$/u;

// The tests of the rules and of this guard write directives as the input they judge. Generated files and vendored
// skills are rewritten whole by their tools, and lint ignores them.
const EXEMPT = [
  "packages/oxlint-plugin/src/rules/*.test.ts",
  "packages/checks/src/*.test.ts",
  "**/*.gen.ts",
  ".agents/skills/**",
];

function exempt(file: string, text: string): boolean {
  return (
    !CODE.test(file) ||
    EXEMPT.some((glob) => matchesGlob(file, glob)) ||
    (TYPE_TEST.test(file) && !SUPPRESSION.test(text.replaceAll(/@ts-expect-error\b/gu, "")))
  );
}

/** The file a header names, from its `+++ new` line; none for a deleted file. */
function fileOf(header: readonly string[]): string | undefined {
  const target = header.find((row) => row.startsWith("+++ "));

  if (target === undefined || target === "+++ /dev/null") return undefined;

  return target.slice(4);
}

/** The added lines of a file's hunks, each with its line in the new file. */
function addedLines(hunks: readonly string[]): { readonly line: number; readonly text: string }[] {
  const lines: { readonly line: number; readonly text: string }[] = [];
  let line = 0;

  for (const row of hunks) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(?<start>\d+)(?:,\d+)? @@/u.exec(row);

    if (hunk !== null) {
      const { start } = hunk.groups ?? {};
      line = Number(start);
    } else if (row.startsWith("+")) {
      lines.push({ line, text: row.slice(1) });
      line += 1;
    }
  }

  return lines;
}

/** One file's part of the diff: its header (`--- old`, `+++ new`) up to its first hunk, then its hunks. */
function suppressionsOfFile(part: string): readonly Suppression[] {
  const rows = part.split("\n");
  const firstHunk = rows.findIndex((row) => row.startsWith("@@"));

  if (firstHunk === -1) return [];
  const file = fileOf(rows.slice(0, firstHunk));

  if (file === undefined) return [];

  return addedLines(rows.slice(firstHunk))
    .filter(({ text }) => SUPPRESSION.test(text) && !exempt(file, text))
    .map(({ line, text }) => ({ file, line, text: text.trim() }));
}

export interface Suppression {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

/**
 * The suppressions a unified diff (`git diff --unified=0 --no-prefix`) adds, each on its line of the new file. An
 * added line may start with `++ ` too: only a file's header names it.
 */
export function addedSuppressions(diff: string): readonly Suppression[] {
  return diff.split(/^(?=diff )/mu).flatMap((part) => suppressionsOfFile(part));
}
