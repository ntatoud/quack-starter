import { dirname, join } from "node:path/posix";

import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

import { isRelative } from "#/imports.ts";

const srcOf = (path: string) => /^(?<src>.*\/src)\//u.exec(path)?.groups?.["src"];

/** The specifier an `export ... from` forwards, if the statement is one. */
const forwardedOf = (node: ESTree.Node): string | undefined => {
  if (node.type !== "ExportAllDeclaration" && node.type !== "ExportNamedDeclaration") {
    return undefined;
  }
  const value = node.source?.value;

  return typeof value === "string" ? value : undefined;
};

export const noPassThrough = defineRule({
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");
    const src = srcOf(filename);

    // A file reaches its own folder by `./`, or by `#/` from the `src` it sits in.
    const isOwn = (specifier: string) => {
      if (isRelative(specifier)) return !specifier.startsWith("..");

      return (
        src !== undefined &&
        specifier.startsWith("#/") &&
        join(src, specifier.slice(2)).startsWith(`${dirname(filename)}/`)
      );
    };

    return {
      Program: (program) => {
        const { body } = program;

        if (body.length === 0) return;
        const forwardsOnly = body.every((node) => {
          const specifier = forwardedOf(node);

          return specifier !== undefined && !isOwn(specifier);
        });

        if (!forwardsOnly) return;
        context.report({
          // On the first line: the whole file would print it all.
          loc: { end: { column: 0, line: 1 }, start: { column: 0, line: 1 } },
          message:
            "This entry point only forwards another module. Import that module directly, or give this one behaviour of its own.",
        });
      },
    };
  },
  meta: {
    docs: {
      description: "A module's entry point that only forwards another module goes.",
    },
    type: "problem",
  },
});
