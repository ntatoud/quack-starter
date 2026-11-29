export type Json = string | number | boolean | null | readonly Json[] | JsonRecord;

export interface JsonRecord {
  readonly [key: string]: Json;
}

export const isRecord = (value: Json | undefined): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// `Array.isArray` loses the JSON type of the items: it narrows to `any[]`.
export function isArray(value: Json | undefined): value is readonly Json[] {
  return Array.isArray(value);
}

export function isString(value: Json | undefined): value is string {
  return typeof value === "string";
}

export const recordOf = (value: Json | undefined): JsonRecord => (isRecord(value) ? value : {});

/** JSON with comments and trailing commas, as `.fallowrc.jsonc` is written. */
export const parseJsonc = (text: string): Json => {
  let json = "";
  let index = 0;

  while (index < text.length) {
    const char = text[index];

    if (char === '"') {
      const end = /"(?:[^"\\]|\\.)*"/uy;

      end.lastIndex = index;
      const string = end.exec(text)?.[0] ?? text.slice(index);

      json += string;
      index += string.length;
    } else if (text.startsWith("//", index)) {
      const newline = text.indexOf("\n", index);

      index = newline === -1 ? text.length : newline;
    } else if (text.startsWith("/*", index)) {
      const close = text.indexOf("*/", index + 2);

      index = close === -1 ? text.length : close + 2;
    } else {
      json += char;
      index += 1;
    }
  }

  // JSON.parse gives JSON, whatever its declared type.
  return JSON.parse(json.replaceAll(/,(?<closing>\s*[}\]])/gu, "$<closing>")) as Json;
};
