import type { ReactElement } from "react";
import type { Role, User, UserStatus } from "@quack/contracts/identity/user";
import { Badge } from "@quack/ui/components/badge";
import { cn } from "cn";
import { DateTime } from "effect";

import { labelOf } from "#/features/users/lib/users-filters.ts";
import { fullName } from "#/features/users/lib/full-name.ts";
import { UserAvatar } from "#/features/users/lib/user-avatar.tsx";
import { timeAgo } from "#/lib/time-ago.ts";

// A dot marks a Status, a fill a Role: the two badges sit side by side.
const statusDot = {
  active: "bg-emerald-500",
  invited: "bg-amber-500",
  suspended: "bg-destructive",
} satisfies Record<UserStatus, string>;

const statusVariant: Readonly<Record<UserStatus, "destructive" | "outline">> = {
  active: "outline",
  invited: "outline",
  suspended: "destructive",
};

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

// U+1F1E6, the regional indicator symbol A, less U+0041, the letter A.
const indicatorOffset = 127_397;

// A flag is two regional indicator symbols, one per letter of the code.
function flagOf(code: string): string {
  return String.fromCodePoint(
    ...Array.from(code, (letter) => indicatorOffset + (letter.codePointAt(0) ?? 0)),
  );
}

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium" });
const dateTimeFormat = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" });

function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function NameCell({ user }: Readonly<{ user: User }>): ReactElement {
  const { profile } = user;

  return (
    <div className="flex min-w-40 items-center gap-3">
      <UserAvatar user={user} size="sm" />
      {profile === null && <span className="text-muted-foreground">No profile</span>}
      {profile !== null && <span className="truncate font-medium">{fullName(profile)}</span>}
    </div>
  );
}

export function StatusBadge({ status }: Readonly<{ status: UserStatus }>): ReactElement {
  const label = labelOf("status", status);

  return (
    <Badge variant={statusVariant[status]}>
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", statusDot[status])} />
      {label}
    </Badge>
  );
}

export function RoleBadge({ role }: Readonly<{ role: Role }>): ReactElement {
  if (role === "admin") return <Badge>Admin</Badge>;

  return <Badge variant="secondary">User</Badge>;
}

export function CountryCell({ code }: Readonly<{ code: string }>): ReactElement {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span aria-hidden="true">{flagOf(code)}</span>
      {regionNames.of(code) ?? code}
    </span>
  );
}

export function DateCell({ date }: Readonly<{ date: DateTime.Utc }>): ReactElement {
  const value = DateTime.toDateUtc(date);

  return (
    <time dateTime={value.toISOString()} className="whitespace-nowrap">
      {dateFormat.format(value)}
    </time>
  );
}

export function OnboardedCell({ date }: Readonly<{ date: DateTime.Utc | null }>): ReactElement {
  if (date === null) return <span className="text-muted-foreground">Not yet</span>;

  return <DateCell date={date} />;
}

export function TimeAgoCell({
  date,
  now,
}: Readonly<{ date: DateTime.Utc | null; now: Date }>): ReactElement {
  if (date === null) return <span className="text-muted-foreground">Never</span>;
  const value = DateTime.toDateUtc(date);

  return (
    <time
      dateTime={value.toISOString()}
      title={dateTimeFormat.format(value)}
      className="whitespace-nowrap"
    >
      {capitalized(timeAgo(value, now))}
    </time>
  );
}
