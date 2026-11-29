/**
 * What a change to the lint or fallow config loosens. A change it cannot tell tightens counts as a loosening: the
 * guard asks approval for it rather than guess.
 */

import { isArray, isRecord, recordOf } from "#/jsonc.ts";
import type { Json, JsonRecord } from "#/jsonc.ts";
import { settingOf } from "#/setting.ts";

function arrayOf(value: Json | undefined): readonly Json[] {
  if (isArray(value)) return value;

  return [];
}

function same(before: Json | undefined, after: Json | undefined): boolean {
  return JSON.stringify(before) === JSON.stringify(after);
}

function without(record: JsonRecord, keys: ReadonlySet<string>): JsonRecord {
  return Object.fromEntries(Object.entries(record).filter(([key]) => !keys.has(key)));
}

/**
 * Any other setting: a list that gains an entry or a value that changes loosens, a list that loses one or a setting
 * removed whole tightens, as every list in these configs (ignores, entries, allowed imports) exempts something.
 */
function widenings(
  path: string,
  base: Json | undefined,
  head: Json | undefined,
): readonly string[] {
  if (same(base, head) || head === undefined) return [];

  if (isArray(head)) {
    const before = arrayOf(base);

    // A rule's options: an object at each position, judged key by key.
    if (head.every((entry, index) => isRecord(entry) && isRecord(before[index]))) {
      return head.flatMap((entry, index) => widenings(`${path}[${index}]`, before[index], entry));
    }

    return head.flatMap((entry) => {
      if (before.some((other) => same(other, entry))) return [];

      return [`${path}: adds ${JSON.stringify(entry)}`];
    });
  }

  if (isRecord(head) && (base === undefined || isRecord(base))) {
    const before = recordOf(base);

    return Object.keys(head).flatMap((key) => widenings(`${path}.${key}`, before[key], head[key]));
  }

  return [`${path}: ${JSON.stringify(base)} → ${JSON.stringify(head)}`];
}

/** A rule new to the config loosens below `error`, as it may turn off what a category turns on; a category does not. */
function added(path: string, head: Json | undefined, newLoosens: boolean): string | undefined {
  if (newLoosens && head !== undefined && settingOf(head).level < 2) {
    return `${path}: set to ${JSON.stringify(head)}`;
  }

  return undefined;
}

/** A rule at the same level, with other options: they mean what the rule makes of them, so name what they add. */
function optionsChange(
  path: string,
  before: readonly Json[],
  after: readonly Json[],
): string | undefined {
  if (same(before, after)) return undefined;

  return widenings(path, before, after).join("; ") || `${path}: its options changed`;
}

interface RuleChange {
  readonly base?: Json | undefined;
  readonly head?: Json | undefined;
  readonly newLoosens?: boolean;
  readonly path: string;
}

function ruleChange({ path, base, head, newLoosens = true }: RuleChange): string | undefined {
  if (base === undefined) return added(path, head, newLoosens);

  const before = settingOf(base);

  if (head === undefined) {
    if (before.level > 0) return `${path}: removed, it falls back to its default`;

    return undefined;
  }

  const after = settingOf(head);

  if (after.level < before.level)
    return `${path}: ${JSON.stringify(base)} → ${JSON.stringify(head)}`;

  if (after.level === before.level && after.level > 0) {
    return optionsChange(path, before.options, after.options);
  }

  return undefined;
}

function ruleChanges({ path, base, head, newLoosens = true }: RuleChange): string[] {
  const before = recordOf(base);
  const after = recordOf(head);

  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap(
    (name) =>
      ruleChange({
        base: before[name],
        head: after[name],
        newLoosens,
        path: `${path}.${name}`,
      }) ?? [],
  );
}

/** Plugins only loosen by going: a rule of a plugin that went is off. */
function removals(path: string, base: Json | undefined, head: Json | undefined): string[] {
  const after = arrayOf(head);

  return arrayOf(base).flatMap((entry) => {
    if (after.some((other) => same(other, entry))) return [];

    return [`${path}: removes ${JSON.stringify(entry)}`];
  });
}

const OVERRIDE_KEYS = new Set(["files", "rules"]);

function occurrenceKey(files: string, occurrence: number): string {
  if (occurrence === 0) return files;

  return `${files}#${occurrence + 1}`;
}

/** Keyed by their files and, as two overrides may share them, by which of those they are. */
function overridesOf(value: Json | undefined): Map<string, JsonRecord> {
  const seen = new Map<string, number>();

  return new Map(
    arrayOf(value).map((override) => {
      const record = recordOf(override);
      const { files: globs } = record;
      const files = JSON.stringify(globs);
      const occurrence = seen.get(files) ?? 0;

      seen.set(files, occurrence + 1);

      return [occurrenceKey(files, occurrence), record] as const;
    }),
  );
}

function overrideChanges(
  base: Json | undefined,
  head: Json | undefined,
  baseRules: JsonRecord,
): string[] {
  const before = overridesOf(base);
  const after = overridesOf(head);

  const changed = [...after].flatMap(([files, override]) => {
    const path = `lint.overrides[files=${files}]`;
    const counterpart = before.get(files);
    const { rules: overrideRules } = override;
    const { rules: counterpartRules } = recordOf(counterpart);
    const rules = recordOf(overrideRules);
    const priorRules = recordOf(counterpartRules);

    const ruleLoosenings = Object.keys(rules).flatMap((name) => {
      const prior = priorRules[name] ?? baseRules[name];

      return ruleChange({ base: prior, head: rules[name], path: `${path}.rules.${name}` }) ?? [];
    });

    const removed = Object.keys(priorRules)
      .filter((name) => !(name in rules))
      .flatMap(
        (name) => ruleChange({ base: priorRules[name], path: `${path}.rules.${name}` }) ?? [],
      );

    const rest = widenings(
      path,
      without(counterpart ?? {}, OVERRIDE_KEYS),
      without(override, OVERRIDE_KEYS),
    );

    return [ruleLoosenings, removed, rest].flat();
  });

  const dropped = [...before]
    .filter(([files]) => !after.has(files))
    .flatMap(([files, { rules }]) => {
      const path = `lint.overrides[files=${files}]`;

      if (ruleChanges({ base: rules, head: {}, path: `${path}.rules` }).length === 0) return [];

      return [`${path}: removed, with the rules it turned on`];
    });

  return [...changed, ...dropped];
}

const HANDLED = new Set(["rules", "categories", "options", "overrides", "plugins", "jsPlugins"]);

function denyWarningsChange(prior: Json | undefined, head: Json | undefined): readonly string[] {
  if (prior === true && head !== true) {
    return [`lint.options.denyWarnings: ${JSON.stringify(head)}, so warnings pass`];
  }

  return [];
}

/** The `denyWarnings` and `reportUnusedDisableDirectives` options, then the others. */
function optionLoosenings(base: Json | undefined, head: Json | undefined): readonly string[] {
  const { denyWarnings, reportUnusedDisableDirectives, ...restOptions } = recordOf(head);

  const {
    denyWarnings: priorDenyWarnings,
    reportUnusedDisableDirectives: priorReport,
    ...priorRestOptions
  } = recordOf(base);

  return [
    ...denyWarningsChange(priorDenyWarnings, denyWarnings),
    ...[
      ruleChange({
        base: priorReport,
        head: reportUnusedDisableDirectives,
        path: "lint.options.reportUnusedDisableDirectives",
      }),
    ].filter((change) => change !== undefined),
    ...widenings("lint.options", priorRestOptions, restOptions),
  ];
}

/** The `lint` block of vite.config.ts. */
export function lintLoosenings(base: Json | undefined, head: Json | undefined): readonly string[] {
  const before = recordOf(base);
  const after = recordOf(head);
  const { options, rules, categories, plugins, jsPlugins, overrides } = after;

  const {
    options: priorOptions,
    rules: priorRules,
    categories: priorCategories,
    plugins: priorPlugins,
    jsPlugins: priorJsPlugins,
    overrides: priorOverrides,
  } = before;

  return [
    ...ruleChanges({ base: priorRules, head: rules, path: "lint.rules" }),
    ...ruleChanges({
      base: priorCategories,
      head: categories,
      newLoosens: false,
      path: "lint.categories",
    }),
    ...optionLoosenings(priorOptions, options),
    ...removals("lint.plugins", priorPlugins, plugins),
    ...removals("lint.jsPlugins", priorJsPlugins, jsPlugins),
    ...overrideChanges(priorOverrides, overrides, recordOf(priorRules)),
    ...widenings("lint", without(before, HANDLED), without(after, HANDLED)),
  ];
}

/** `.fallowrc.jsonc`, parsed. */
export function fallowLoosenings(
  base: Json | undefined,
  head: Json | undefined,
): readonly string[] {
  const { rules: priorRules, ...priorRest } = recordOf(base);
  const { rules, ...rest } = recordOf(head);

  return [
    ...ruleChanges({ base: priorRules, head: rules, path: "fallow.rules" }),
    ...widenings("fallow", priorRest, rest),
  ];
}
