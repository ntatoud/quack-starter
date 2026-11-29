import { describe, expect, it, vi } from "vite-plus/test";

import { addedSuppressions } from "#/suppressions.ts";

vi.setConfig({ testTimeout: 5000 });

function diffOf(file: string, start: number, lines: readonly string[]): string {
  return [
    `diff --git ${file} ${file}`,
    `--- ${file}`,
    `+++ ${file}`,
    `@@ -${start},0 +${start},${lines.length} @@`,
    ...lines,
  ].join("\n");
}

describe("addedSuppressions()", () => {
  it("finds each kind of suppression an added line opens, on its line of the new file", () => {
    expect.hasAssertions();

    const diff = diffOf("src/a.ts", 10, [
      "+// oxlint-disable-next-line no-console -- prints",
      "-const removed = 1;",
      "+const x = 1; // eslint-disable-line eqeqeq -- loose",
      "+// @ts-ignore",
      "+/* @ts-expect-error -- wrong */",
      "+// fallow-ignore-next-line unused-export",
      "+ * @expected-unused",
    ]);

    expect(addedSuppressions(diff).map(({ line, text }) => [line, text])).toStrictEqual([
      [10, "// oxlint-disable-next-line no-console -- prints"],
      [11, "const x = 1; // eslint-disable-line eqeqeq -- loose"],
      [12, "// @ts-ignore"],
      [13, "/* @ts-expect-error -- wrong */"],
      [14, "// fallow-ignore-next-line unused-export"],
      [15, "* @expected-unused"],
    ]);
  });

  it("skips removed lines, prose that names a directive, and deleted files", () => {
    expect.hasAssertions();

    const diff = [
      diffOf("src/a.ts", 1, [
        "-// oxlint-disable-next-line no-console -- prints",
        "+// A directive such as oxlint-disable-next-line hides a rule.",
        '+const directive = "@ts-ignore";',
      ]),
      "diff --git src/b.ts src/b.ts",
      "--- src/b.ts",
      "+++ /dev/null",
      "@@ -1,1 +0,0 @@",
      "-// @ts-ignore",
    ].join("\n");

    expect(addedSuppressions(diff)).toStrictEqual([]);
  });

  it("lets a type test expect an error, and nothing else", () => {
    expect.hasAssertions();

    const diff = diffOf("src/a.test.ts", 3, [
      "+// @ts-expect-error -- a query is never Idle.",
      "+// oxlint-disable-next-line no-console -- prints",
    ]);

    expect(addedSuppressions(diff)).toStrictEqual([
      { file: "src/a.test.ts", line: 4, text: "// oxlint-disable-next-line no-console -- prints" },
    ]);
  });

  it("reads an added line that starts with ++ as content", () => {
    expect.hasAssertions();

    const diff = diffOf("src/a.ts", 1, ["+++ counter", "+// @ts-ignore"]);

    expect(addedSuppressions(diff)).toStrictEqual([
      { file: "src/a.ts", line: 2, text: "// @ts-ignore" },
    ]);
  });

  it("skips docs, generated files and vendored skills, which quote directives", () => {
    expect.hasAssertions();

    const diff = [
      diffOf("docs/lint.md", 1, ["+// oxlint-disable-next-line x -- y"]),
      diffOf("apps/web/src/routeTree.gen.ts", 1, ["+/* eslint-disable */"]),
      diffOf(".agents/skills/x/example.ts", 1, ["+// @ts-ignore"]),
    ].join("\n");

    expect(addedSuppressions(diff)).toStrictEqual([]);
  });

  it("lets the tests of the rules write directives as their input", () => {
    expect.hasAssertions();

    const diff = diffOf("packages/oxlint-plugin/src/rules/x.test.ts", 1, [
      "+  code: `// oxlint-disable-next-line no-console`,",
    ]);

    expect(addedSuppressions(diff)).toStrictEqual([]);
  });
});
