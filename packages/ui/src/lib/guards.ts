export function isFunction<Value>(
  value: Value,
): value is Extract<Value, (...args: readonly never[]) => void> {
  return typeof value === "function";
}

export function isText(value: unknown): value is string {
  return typeof value === "string";
}

export function isNumber(value: unknown): value is number {
  return typeof value === "number";
}
