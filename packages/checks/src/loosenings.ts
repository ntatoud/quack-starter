/**
 * What a change to the lint or fallow config loosens. A change it cannot tell tightens counts as a loosening: the
 * guard asks approval for it rather than guess.
 */

import { isRecord, type Json, type JsonRecord, recordOf } from "#/jsonc.ts";

const arrayOf = (value: Json | undefined): ReadonlyArray<Json> =>
  Array.isArray(value) ? value : [];

const same = (a: Json | undefined, b: Json | undefined) => JSON.stringify(a) === JSON.stringify(b);

const without = (record: JsonRecord, keys: ReadonlySet<string>) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => !keys.has(key)));

const LEVELS = new Map([
  ["off", 0],
  ["allow", 0],
  ["0", 0],
  ["warn", 1],
  ["1", 1],
  ["error", 2],
  ["deny", 2],
  ["2", 2],
]);

/** A rule's setting: its level, 0 to 2, and the options after it. */
const settingOf = (value: Json | undefined) => {
  const [level, ...options] = Array.isArray(value) ? value : [value];

  return { level: LEVELS.get(String(level)) ?? 0, options };
};

/**
 * Any other setting: a list that gains an entry or a value that changes loosens, a list that loses one or a setting
 * removed whole tightens, as every list in these configs (ignores, entries, allowed imports) exempts something.
 */
const widenings = (
  path: string,
  base: Json | undefined,
  head: Json | undefined,
): ReadonlyArray<string> => {
  if (same(base, head) || head === undefined) return [];

  if (Array.isArray(head)) {
    const before = arrayOf(base);

    // A rule's options: an object at each position, judged key by key.
    if (head.every((entry, index) => isRecord(entry) && isRecord(before[index]))) {
      return head.flatMap((entry, index) => widenings(`${path}[${index}]`, before[index], entry));
    }

    return head.flatMap((entry) =>
      before.some((other) => same(other, entry)) ? [] : [`${path}: adds ${JSON.stringify(entry)}`],
    );
  }

  if (isRecord(head) && (base === undefined || isRecord(base))) {
    const before = recordOf(base);

    return Object.keys(head).flatMap((key) => widenings(`${path}.${key}`, before[key], head[key]));
  }

  return [`${path}: ${JSON.stringify(base)} → ${JSON.stringify(head)}`];
};

/** A rule new to the config loosens below `error`, as it may turn off what a category turns on; a category does not. */
const added = (path: string, head: Json | undefined, newLoosens: boolean) =>
  newLoosens && head !== undefined && settingOf(head).level < 2
    ? `${path}: set to ${JSON.stringify(head)}`
    : undefined;

/** A rule at the same level, with other options: they mean what the rule makes of them, so name what they add. */
const optionsChange = (path: string, before: ReadonlyArray<Json>, after: ReadonlyArray<Json>) =>
  same(before, after)
    ? undefined
    : widenings(path, before, after).join("; ") || `${path}: its options changed`;

const ruleChange = (
  path: string,
  base: Json | undefined,
  head: Json | undefined,
  newLoosens = true,
): string | undefined => {
  if (base === undefined) return added(path, head, newLoosens);

  const before = settingOf(base);

  if (head === undefined) {
    return before.level > 0 ? `${path}: removed, it falls back to its default` : undefined;
  }

  const after = settingOf(head);

  if (after.level < before.level)
    return `${path}: ${JSON.stringify(base)} → ${JSON.stringify(head)}`;

  return after.level === before.level && after.level > 0
    ? optionsChange(path, before.options, after.options)
    : undefined;
};

const ruleChanges = (
  path: string,
  base: Json | undefined,
  head: Json | undefined,
  newLoosens = true,
) => {
  const before = recordOf(base);
  const after = recordOf(head);

  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(
    (name) => ruleChange(`${path}.${name}`, before[name], after[name], newLoosens) ?? [],
  );
};

/** Plugins only loosen by going: a rule of a plugin that went is off. */
const removals = (path: string, base: Json | undefined, head: Json | undefined) => {
  const after = arrayOf(head);

  return arrayOf(base).flatMap((entry) =>
    after.some((other) => same(other, entry)) ? [] : [`${path}: removes ${JSON.stringify(entry)}`],
  );
};

const OVERRIDE_KEYS = new Set(["files", "rules"]);

/** Keyed by their files and, as two overrides may share them, by which of those they are. */
const overridesOf = (value: Json | undefined) => {
  const seen = new Map<string, number>();

  return new Map(
    arrayOf(value).map((override) => {
      const files = JSON.stringify(recordOf(override)["files"]);
      const occurrence = seen.get(files) ?? 0;

      seen.set(files, occurrence + 1);

      return [occurrence === 0 ? files : `${files}#${occurrence + 1}`, recordOf(override)] as const;
    }),
  );
};

const overrideChanges = (base: Json | undefined, head: Json | undefined, baseRules: JsonRecord) => {
  const before = overridesOf(base);
  const after = overridesOf(head);

  const changed = Array.from(after).flatMap(([files, override]) => {
    const path = `lint.overrides[files=${files}]`;
    const counterpart = before.get(files);
    const rules = recordOf(override["rules"]);
    const priorRules = recordOf(counterpart?.["rules"]);

    const ruleLoosenings = Object.keys(rules).flatMap((name) => {
      const prior = priorRules[name] ?? baseRules[name];

      return ruleChange(`${path}.rules.${name}`, prior, rules[name]) ?? [];
    });

    const removed = Object.keys(priorRules)
      .filter((name) => !(name in rules))
      .flatMap((name) => ruleChange(`${path}.rules.${name}`, priorRules[name], undefined) ?? []);

    const rest = widenings(
      path,
      without(counterpart ?? {}, OVERRIDE_KEYS),
      without(override, OVERRIDE_KEYS),
    );

    return ruleLoosenings.concat(removed, rest);
  });

  const dropped = Array.from(before)
    .filter(([files]) => !after.has(files))
    .flatMap(([files, override]) =>
      ruleChanges(`lint.overrides[files=${files}].rules`, override["rules"], {}).length > 0
        ? [`lint.overrides[files=${files}]: removed, with the rules it turned on`]
        : [],
    );

  return [...changed, ...dropped];
};

const HANDLED = new Set(["rules", "categories", "options", "overrides", "plugins", "jsPlugins"]);

/** The `lint` block of vite.config.ts. */
export const lintLoosenings = (
  base: Json | undefined,
  head: Json | undefined,
): ReadonlyArray<string> => {
  const before = recordOf(base);
  const after = recordOf(head);
  const options = recordOf(after["options"]);
  const priorOptions = recordOf(before["options"]);

  const { denyWarnings, reportUnusedDisableDirectives, ...restOptions } = options;

  const {
    denyWarnings: priorDenyWarnings,
    reportUnusedDisableDirectives: priorReport,
    ...priorRestOptions
  } = priorOptions;

  return [
    ...ruleChanges("lint.rules", before["rules"], after["rules"]),
    ...ruleChanges("lint.categories", before["categories"], after["categories"], false),
    ...(priorDenyWarnings === true && denyWarnings !== true
      ? [`lint.options.denyWarnings: ${JSON.stringify(denyWarnings)}, so warnings pass`]
      : []),
    ...[
      ruleChange(
        "lint.options.reportUnusedDisableDirectives",
        priorReport,
        reportUnusedDisableDirectives,
      ),
    ].filter((change) => change !== undefined),
    ...widenings("lint.options", priorRestOptions, restOptions),
    ...removals("lint.plugins", before["plugins"], after["plugins"]),
    ...removals("lint.jsPlugins", before["jsPlugins"], after["jsPlugins"]),
    ...overrideChanges(before["overrides"], after["overrides"], recordOf(before["rules"])),
    ...widenings("lint", without(before, HANDLED), without(after, HANDLED)),
  ];
};

/** `.fallowrc.jsonc`, parsed. */
export const fallowLoosenings = (
  base: Json | undefined,
  head: Json | undefined,
): ReadonlyArray<string> => {
  const { rules: priorRules, ...priorRest } = recordOf(base);
  const { rules, ...rest } = recordOf(head);

  return [
    ...ruleChanges("fallow.rules", priorRules, rules),
    ...widenings("fallow", priorRest, rest),
  ];
};
