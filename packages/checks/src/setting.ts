/** How the lint config sets a rule: a level alone, or a list of the level and the rule's options. */

import { isArray, isRecord } from "#/jsonc.ts";
import type { Json } from "#/jsonc.ts";

const OFF = 0;
const WARN = 1;
const ERROR = 2;

const LEVELS = new Map([
  ["off", OFF],
  ["allow", OFF],
  ["0", OFF],
  ["warn", WARN],
  ["1", WARN],
  ["error", ERROR],
  ["deny", ERROR],
  ["2", ERROR],
]);

/** A level as the config spells it, a name or a number; a list or an object names no level. */
function levelName(level: Json | undefined): string {
  if (isRecord(level) || isArray(level)) {
    return "";
  }

  return String(level);
}

// An absent setting reads as `null`, which names no level as `undefined` does, so the options stay JSON.
function listOf(value: Json | undefined): readonly Json[] {
  if (isArray(value)) return value;

  return [value ?? null];
}

/** A rule's setting: its level, 0 to 2, and the options after it. */
export interface Setting {
  readonly level: number;
  readonly options: readonly Json[];
}

export function settingOf(value: Json | undefined): Setting {
  const [level, ...options] = listOf(value);

  return { level: LEVELS.get(levelName(level)) ?? OFF, options };
}
