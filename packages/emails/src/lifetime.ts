import { Duration } from "effect";

function count(amount: number, unit: string) {
  return `${amount} ${unit}${amount === 1 ? "" : "s"}`;
}

export function formatLifetime(lifetime: Duration.Duration): string {
  const hours = Duration.toHours(lifetime);

  return Number.isInteger(hours)
    ? count(hours, "hour")
    : count(Math.round(Duration.toMinutes(lifetime)), "minute");
}
