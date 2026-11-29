import { defineRule } from "vite-plus/lint/plugins";

const DIRECTIVE = /^\s*(?:oxlint|eslint)-(disable|enable)(-next-line|-line)?(?=\s|$)(.*)$/su;

type Options = ReadonlyArray<{ readonly never: string[] }>;

// oxlint takes a core rule with or without its `eslint/` prefix.
const core = (rule: string) => rule.replace(/^eslint\//u, "");

const complaintAbout = (
  [, verb, scope, rest]: RegExpExecArray,
  never: ReadonlyArray<string>,
): string | undefined => {
  if (verb === "enable" || scope === undefined) {
    return "Disable a rule on one line only, with `oxlint-disable-next-line <rule> -- <why>`: a block or a whole file hides what lands in it later.";
  }

  const [names = "", ...why] = (rest ?? "").split(/\s--\s?/u);

  const rules = names
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");

  if (rules.length === 0) {
    return "Name the rules to disable: a directive with none disables every rule.";
  }

  if (why.join("").trim() === "") {
    return "Say why after ` -- `: the reason is what a reviewer judges.";
  }

  const forbidden = rules.filter((rule) => never.some((name) => core(name) === core(rule)));

  if (forbidden.length > 0) {
    return `${forbidden.join(", ")} cannot be disabled: change the code, or the rule's options in vite.config.ts.`;
  }

  return undefined;
};

export default defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A disable directive covers one line, names its rules, says why, and never names a rule of the `never` list.",
    },
    schema: [
      {
        type: "object",
        properties: { never: { type: "array", items: { type: "string" } } },
        additionalProperties: false,
      },
    ],
  },
  create: (context) => ({
    Program: () => {
      // The linter checks the options against `schema` before the rule runs.
      const never = (context.options as Options)[0]?.never ?? [];
      const { sourceCode } = context;

      for (const comment of sourceCode.getAllComments()) {
        if (comment.type === "Shebang") continue;
        const directive = DIRECTIVE.exec(comment.value);

        if (directive === null) continue;
        const message = complaintAbout(directive, never);

        if (message === undefined) continue;
        context.report({ loc: sourceCode.getLoc(comment), message });
      }
    },
  }),
});
