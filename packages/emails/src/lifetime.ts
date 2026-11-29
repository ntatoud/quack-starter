import { Duration } from "effect";

function count(amount: number, unit: string): string {
  if (amount === 1) return `${amount} ${unit}`;

  return `${amount} ${unit}s`;
}

export function formatLifetime(lifetime: Duration.Duration): string {
  const hours = Duration.toHours(lifetime);

  if (Number.isInteger(hours)) return count(hours, "hour");

  return count(Math.round(Duration.toMinutes(lifetime)), "minute");
}
