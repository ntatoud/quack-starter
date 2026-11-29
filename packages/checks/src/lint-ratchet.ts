/**
 * The lint ratchet: the errors oxlint reports, counted per `<file> <plugin>(<rule>)`, against `lint-baseline.json`.
 * A count may only go down, and the baseline goes down with it, so it never holds slack a new error could fill.
 */

import { isRecord } from "#/jsonc.ts";
import type { Json } from "#/jsonc.ts";

// An unused disable directive and a parse error name no rule.
const UNNAMED = "oxlint(unnamed)";

const fileOf = (key: string) => key.slice(0, key.lastIndexOf(" "));

const errors = (count: number) => `${count} ${count === 1 ? "error" : "errors"}`;

export const BASELINE = "lint-baseline.json";

export type Counts = Readonly<Record<string, number>>;

export interface Diagnostic {
  readonly filename: string;
  readonly code?: string | undefined;
}

/** Sorted by key, so the baseline file diffs line by line. */
export const tally = (diagnostics: readonly Diagnostic[]): Counts => {
  const counts = new Map<string, number>();

  for (const { filename, code } of diagnostics) {
    const key = `${filename} ${code ?? UNNAMED}`;

    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  return Object.fromEntries([...counts].toSorted(([a], [b]) => Number(a > b) - Number(a < b)));
};

/** The keys whose count in `counts` is above their count in `limit`, a key `limit` lacks counting 0. */
export const above = (counts: Counts, limit: Counts): [string, number][] =>
  Object.entries(counts).filter(([key, count]) => count > (limit[key] ?? 0));

/**
 * What fails the ratchet: a count above its entry, or below it. Given the files linted, only their entries are
 * judged, as the staged hook lints only the staged files.
 */
export const ratchet = ({
  baseline,
  current,
  files,
}: {
  readonly baseline: Counts;
  readonly current: Counts;
  readonly files?: readonly string[] | undefined;
}): readonly string[] => {
  const linted = files === undefined ? undefined : new Set(files);

  const judged = Object.fromEntries(
    Object.entries(baseline).filter(([key]) => linted === undefined || linted.has(fileOf(key))),
  );

  return [
    ...above(current, judged).map(
      ([key, count]) =>
        `${key}: ${errors(count)}, the baseline allows ${judged[key] ?? 0}. Fix the code.`,
    ),
    ...above(judged, current).map(
      ([key, count]) =>
        `${key}: ${errors(current[key] ?? 0)}, the baseline holds ${count}. Lower it: run \`pnpm lint:baseline\`.`,
    ),
  ];
};

/** A baseline as JSON holds it; undefined when it is not an object of counts. */
export const countsOf = (value: Json): Counts | undefined =>
  isRecord(value) &&
  Object.values(value).every((count) => Number.isInteger(count) && Number(count) > 0)
    ? (value as Counts)
    : undefined;
