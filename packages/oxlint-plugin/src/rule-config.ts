// What a rule is configured with in vite.config.ts: the linter checks it against the rule's `schema` before the rule runs, and these narrow it for TypeScript.

function isRecord(value: Json | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isArray(value: Json): value is readonly Json[] {
  return Array.isArray(value);
}

export type Json = string | number | boolean | null | readonly Json[] | JsonRecord;

export interface JsonRecord {
  readonly [key: string]: Json;
}

export function isString(value: Json): value is string {
  return typeof value === "string";
}

export function isNumber(value: Json): value is number {
  return typeof value === "number";
}

/** The value of `key` in the object a rule is configured with, or null. */
export function configOf(config: readonly Json[], key: string): Json {
  const [first] = config;

  if (!isRecord(first)) return null;

  return first[key] ?? null;
}

export function stringsOf(value: Json): readonly string[] {
  if (!isArray(value)) return [];

  return value.filter((entry) => isString(entry));
}
