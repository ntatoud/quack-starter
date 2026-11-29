import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { noPickIntersections as rule } from "#/rules/no-pick-intersections.ts";

const ConfiguredRuleTester = Object.assign(RuleTester, { describe, it });

const filename = "/repo/apps/web/src/features/todos/queries.ts";

function error(name: string, utility: string): RuleTester.Error {
  return {
    message: `Write \`interface ${name} extends ${utility}<…> { … }\` instead of an intersection: in an interface a member that clashes with a picked key is a compile error, where an intersection quietly makes it \`never\`.`,
  };
}

new ConfiguredRuleTester().run("no-pick-intersections", rule, {
  invalid: [
    {
      code: "type Row = Pick<User, 'id'> & { extra: string };",
      errors: [error("Row", "Pick")],
      filename,
    },
    {
      code: "export type Row = { extra: string } & Omit<User, 'id'>;",
      errors: [error("Row", "Omit")],
      filename,
    },
  ],
  valid: [
    { code: "interface Row extends Pick<User, 'id'> { extra: string }", filename },
    { code: "type Row = Pick<User, 'id'> & Other;", filename },
    { code: "type Row<T> = Pick<T, 'id'> & { extra: string };", filename },
    { code: "type Shape = A | B; type Row = Pick<Shape, 'id'> & { extra: string };", filename },
    { code: "type Row = Pick<Page<User>, 'id'> & { extra: string };", filename },
  ],
});
