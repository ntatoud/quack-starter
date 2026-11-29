import { definePlugin } from "vite-plus/lint/plugins";

import { disableDirectives } from "#/rules/disable-directives.ts";
import { moduleBoundaries } from "#/rules/module-boundaries.ts";
import { noRelativeImports } from "#/rules/no-relative-imports.ts";
import { noSqlUnsafe } from "#/rules/no-sql-unsafe.ts";
import { noUselessComments } from "#/rules/no-useless-comments.ts";
import { testPlacement } from "#/rules/test-placement.ts";

export default definePlugin({
  meta: { name: "quack" },
  rules: {
    "disable-directives": disableDirectives,
    "module-boundaries": moduleBoundaries,
    "no-relative-imports": noRelativeImports,
    "no-sql-unsafe": noSqlUnsafe,
    "no-useless-comments": noUselessComments,
    "test-placement": testPlacement,
  },
});
