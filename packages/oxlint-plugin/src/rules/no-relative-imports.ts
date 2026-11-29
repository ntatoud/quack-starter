import { defineRule } from "vite-plus/lint/plugins";

import { forEachImport, isRelative } from "#/imports.ts";

export const noRelativeImports = defineRule({
  create: (context) =>
    forEachImport((specifier, node) => {
      if (!isRelative(specifier)) return;
      context.report({
        message: `Relative import "${specifier}". Use the package alias instead: "#/..." maps to this package's src folder.`,
        node,
      });
    }),
  meta: {
    docs: {
      description: "Import through the package alias (#/...), never through a relative path.",
    },
    type: "problem",
  },
});
