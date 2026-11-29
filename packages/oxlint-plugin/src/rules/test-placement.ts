import { matchesGlob, relative } from "node:path/posix";

import { defineRule } from "vite-plus/lint/plugins";

const isTest = (path: string) => /\.test\.tsx?$/u.test(path);

type Options = readonly { readonly allow: string[] }[];

export const testPlacement = defineRule({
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
      Program: () => {
        context.report({
          loc: { end: { column: 0, line: 1 }, start: { column: 0, line: 1 } },
          message:
            "A test sits only at a tested interface, and this path is none: test it through its module's index.ts, or its package's exports.",
        });
      },
    };
  },
  meta: {
    docs: {
      description:
        "A test file sits only at a tested interface, which the `allow` globs name, relative to the linter's cwd; it is judged by its path.",
    },
    schema: [
      {
        additionalProperties: false,
        properties: { allow: { items: { type: "string" }, type: "array" } },
        type: "object",
      },
    ],
    type: "problem",
  },
});
