import type { Grant } from "@quack/contracts/grants/grant";
import { Button } from "@quack/ui/components/button";
import { Skeleton } from "@quack/ui/components/skeleton";
import { matchQuery } from "@quack/ui-state/ui-state";
import { useQuery } from "@tanstack/react-query";
import { Option } from "effect";
import { CircleAlertIcon } from "lucide-react";
import { useId } from "react";
import type { ReactNode, ReactElement } from "react";

import { LoadFailed } from "#/components/load-failed.tsx";
import { attentionOf } from "#/features/grants/lib/grant-attention.ts";
import { GrantEntry } from "#/features/grants/lib/grant-entry.tsx";
import { GrantsEmpty } from "#/features/grants/lib/grants-empty.tsx";
import { api } from "#/lib/api.ts";

function Group({
  title,
  icon,
  grants,
  now,
}: Readonly<{
  title: string;
  icon?: ReactNode;
  grants: readonly Grant[];
  now: Date;
}>): ReactNode {
  const titleId = useId();

  if (grants.length === 0) return null;

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-2">
      <h2 id={titleId} className="flex items-center gap-2 text-sm font-medium">
        {icon}
        {title}
      </h2>
      <ul className="divide-y rounded-xl border">
        {grants.map((grant) => (
          <GrantEntry key={grant.id} grant={grant} attention={attentionOf(grant, now)} now={now} />
        ))}
      </ul>
    </section>
  );
}

function Groups({ grants, now }: Readonly<{ grants: readonly Grant[]; now: Date }>): ReactElement {
  if (grants.length === 0) return <GrantsEmpty />;

  return (
    <>
      <Group
        title="Needs a look"
        icon={<CircleAlertIcon aria-hidden className="size-4 text-warning" />}
        grants={grants.filter((grant) => attentionOf(grant, now).length > 0)}
        now={now}
      />
      <Group
        title="Active"
        grants={grants.filter((grant) => attentionOf(grant, now).length === 0)}
        now={now}
      />
    </>
  );
}

/** The AI Clients that can act for the Current User: those that need a look first, each saying why. */
export function GrantsList(): ReactElement {
  const grants = useQuery(api.grants.list.queryOptions());

  return matchQuery(grants, {
    Error: () => (
      <LoadFailed
        title="Could not load your AI Clients"
        retrying={grants.isFetching}
        onRetry={async () => await grants.refetch()}
      />
    ),
    Pending: () => (
      <>
        <output className="sr-only">Loading AI Clients…</output>
        <ul className="divide-y rounded-xl border" aria-hidden="true">
          {[0, 1].map((row) => (
            <li key={row} className="flex flex-col gap-2 px-5 py-4">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-4 w-1/2" />
            </li>
          ))}
        </ul>
      </>
    ),
    Success: ({ data, refreshError }) => (
      <div className="flex flex-col gap-6">
        {Option.isSome(refreshError) && (
          <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
            <span>Could not refresh your AI Clients.</span>
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 text-sm"
              disabled={grants.isFetching}
              onClick={async () => {
                await grants.refetch();
              }}
            >
              Try again
            </Button>
          </p>
        )}
        <Groups grants={data} now={new Date(grants.dataUpdatedAt)} />
      </div>
    ),
  });
}
