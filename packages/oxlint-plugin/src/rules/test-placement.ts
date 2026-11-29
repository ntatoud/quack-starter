import { matchesGlob, relative } from "node:path/posix";

import { defineRule } from "vite-plus/lint/plugins";

const isTest = (path: string) => /\.test\.tsx?$/u.test(path);

type Options = readonly { readonly allow: string[] }[];

export const testPlacement = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A test file sits only at a tested interface, which the `allow` globs name, relative to the linter's cwd; it is judged by its path.",
    },
    schema: [
      {
        type: "object",
        properties: { allow: { type: "array", items: { type: "string" } } },
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");

    if (!isTest(filename)) return {};
    // The linter checks the options against `schema` before the rule runs.
    const allow = (context.options as Options)[0]?.allow ?? [];

    // Relative, as `**` crosses no dot folder, and a worktree may sit in one.
    const path = relative(context.cwd.replaceAll("\\", "/"), filename);

    if (allow.some((glob) => matchesGlob(path, glob))) return {};

    return {
      // On the first line: the whole file would print it all.
      Program: () =>
        context.report({
          loc: { start: { line: 1, column: 0 }, end: { line: 1, column: 0 } },
          message:
            "A test sits only at a tested interface, and this path is none: test it through its module's index.ts, or its package's exports.",
        }),
    };
  },
});
