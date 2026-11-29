/** Where `search` starts, searched from `from`; the end of the text when it is missing. */
function indexOrEnd(text: string, search: string, from: number): number {
  const found = text.indexOf(search, from);

  if (found === -1) return text.length;

  return found;
}

function isJson(value: unknown): value is Json {
  if (Array.isArray(value)) return value.every((entry) => isJson(entry));

  if (typeof value === "object")
    return value === null || Object.values(value).every((entry) => isJson(entry));

  return ["boolean", "number", "string"].includes(typeof value);
}

export type Json = string | number | boolean | null | readonly Json[] | JsonRecord;

export interface JsonRecord {
  readonly [key: string]: Json;
}

export function isRecord(value: Json | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// `Array.isArray` loses the JSON type of the items: it narrows to `any[]`.
export function isArray(value: Json | undefined): value is readonly Json[] {
  return Array.isArray(value);
}

export function isString(value: Json | undefined): value is string {
  return typeof value === "string";
}

export function recordOf(value: Json | undefined): JsonRecord {
  if (isRecord(value)) return value;

  return {};
}

/** JSON with comments and trailing commas, as `.fallowrc.jsonc` is written. */
export function parseJsonc(text: string): Json {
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
      index = indexOrEnd(text, "\n", index);
    } else if (text.startsWith("/*", index)) {
      index = Math.min(indexOrEnd(text, "*/", index + 2) + 2, text.length);
    } else {
      json += char;
      index += 1;
    }
  }

  const parsed: unknown = JSON.parse(json.replaceAll(/,(?<closing>\s*[}\]])/gu, "$<closing>"));

  // JSON.parse gives JSON, though it declares `any`.
  if (!isJson(parsed)) throw new SyntaxError("JSON.parse gave a value JSON cannot hold.");

  return parsed;
}
