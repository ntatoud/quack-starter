import { definePlugin } from "vite-plus/lint/plugins";

import { brandedIds } from "#/rules/branded-ids.ts";
import { disableDirectives } from "#/rules/disable-directives.ts";
import { effectErrors } from "#/rules/effect-errors.ts";
import { glossaryTerms } from "#/rules/glossary-terms.ts";
import { maxFileTokens } from "#/rules/max-file-tokens.ts";
import { moduleBoundaries } from "#/rules/module-boundaries.ts";
import { noOverloads } from "#/rules/no-overloads.ts";
import { noPassThrough } from "#/rules/no-pass-through.ts";
import { noPickIntersections } from "#/rules/no-pick-intersections.ts";
import { noRelativeImports } from "#/rules/no-relative-imports.ts";
import { noSqlUnsafe } from "#/rules/no-sql-unsafe.ts";
import { noUnsafeAs } from "#/rules/no-unsafe-as.ts";
import { noUselessComments } from "#/rules/no-useless-comments.ts";
import { testPlacement } from "#/rules/test-placement.ts";

export default definePlugin({
  meta: { name: "quack" },
  rules: {
    "branded-ids": brandedIds,
    "disable-directives": disableDirectives,
    "effect-errors": effectErrors,
    "glossary-terms": glossaryTerms,
    "max-file-tokens": maxFileTokens,
    "module-boundaries": moduleBoundaries,
    "no-overloads": noOverloads,
    "no-pass-through": noPassThrough,
    "no-pick-intersections": noPickIntersections,
    "no-relative-imports": noRelativeImports,
    "no-sql-unsafe": noSqlUnsafe,
    "no-unsafe-as": noUnsafeAs,
    "no-useless-comments": noUselessComments,
    "test-placement": testPlacement,
  },
});
