import * as Path from "node:path/posix";

export interface Suppression {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

// A directive opens its comment; prose that names one is no directive.
const SUPPRESSION =
  /(?:\/\/|\/\*+|^\s*\*)\s*(?:(?:oxlint|eslint)-(?:disable|enable)|@ts-(?:ignore|nocheck|expect-error)\b|fallow-ignore|@expected-unused\b)/;

// A type test expects a compile error on purpose; anywhere else `@ts-expect-error` hides one.
const TYPE_TEST = /\.test\.tsx?$/;

// The tests of the rules and of this guard write directives as the input they judge.
const EXEMPT = ["packages/oxlint-plugin/src/rules/*.test.ts", "packages/checks/src/*.test.ts"];

const exempt = (file: string, text: string) =>
  EXEMPT.some((glob) => Path.matchesGlob(file, glob)) ||
  (TYPE_TEST.test(file) && !text.replace(/@ts-expect-error\b/g, "").match(SUPPRESSION));

/** The suppressions a unified diff (`git diff --unified=0 --no-prefix`) adds, each on its line of the new file. */
export const addedSuppressions = (diff: string): ReadonlyArray<Suppression> => {
  const added: Array<Suppression> = [];
  let file: string | undefined;
  let line = 0;

  for (const row of diff.split("\n")) {
    if (row.startsWith("+++ ")) {
      file = row === "+++ /dev/null" ? undefined : row.slice(4);
      continue;
    }

    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row);

    if (hunk !== null) {
      line = Number(hunk[1]);
      continue;
    }

    if (file === undefined || !row.startsWith("+")) continue;

    const text = row.slice(1);

    if (SUPPRESSION.test(text) && !exempt(file, text))
      added.push({ file, line, text: text.trim() });
    line += 1;
  }

  return added;
};
