function plural(count: number, unit: string) {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** Rounded up: the wait is never shorter than what the form says. */
export function tooManyAttemptsMessage(retryAfter: number): string {
  return `Too many attempts. Try again in ${
    retryAfter < 60 ? plural(retryAfter, "second") : plural(Math.ceil(retryAfter / 60), "minute")
  }.`;
}
