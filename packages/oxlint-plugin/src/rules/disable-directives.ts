import { defineRule } from "vite-plus/lint/plugins";

const DIRECTIVE =
  /^\s*(?:oxlint|eslint)-(?<verb>disable|enable)(?<scope>-next-line|-line)?(?=\s|$)(?<rest>.*)$/su;

type Options = readonly { readonly never: string[] }[];

// `oxlint` takes a core rule with or without its `eslint/` prefix.
const core = (rule: string) => rule.replace(/^eslint\//u, "");

const complaintAbout = ({ groups }: RegExpExecArray, never: readonly string[]): string | null => {
  const { verb, scope, rest } = groups ?? {};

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

  return null;
};

export const disableDirectives = defineRule({
  create: (context) => ({
    Program: () => {
      // The linter checks the options against `schema` before the rule runs.
      const never = (context.options as Options)[0]?.never ?? [];
      const { sourceCode } = context;

      for (const comment of sourceCode.getAllComments()) {
        if (comment.type !== "Shebang") {
          const directive = DIRECTIVE.exec(comment.value);

          if (directive !== null) {
            const message = complaintAbout(directive, never);

            if (message !== null) context.report({ loc: sourceCode.getLoc(comment), message });
          }
        }
      }
    },
  }),
  meta: {
    docs: {
      description:
        "A disable directive covers one line, names its rules, says why, and never names a rule of the `never` list.",
    },
    schema: [
      {
        additionalProperties: false,
        properties: { never: { items: { type: "string" }, type: "array" } },
        type: "object",
      },
    ],
    type: "problem",
  },
});
