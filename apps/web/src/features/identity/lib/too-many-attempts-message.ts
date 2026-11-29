function plural(count: number, unit: string): string {
  if (count === 1) return `${count} ${unit}`;

  return `${count} ${unit}s`;
}

function waitOf(retryAfter: number): string {
  if (retryAfter < 60) return plural(retryAfter, "second");

  return plural(Math.ceil(retryAfter / 60), "minute");
}

/** Rounded up: the wait is never shorter than what the form says. */
export function tooManyAttemptsMessage(retryAfter: number): string {
  return `Too many attempts. Try again in ${waitOf(retryAfter)}.`;
}
