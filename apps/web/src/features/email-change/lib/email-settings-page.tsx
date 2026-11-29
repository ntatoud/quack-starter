import type { ReactElement } from "react";
import { Skeleton } from "@quack/ui/components/skeleton";
import { matchQuery } from "@quack/ui-state/ui-state";
import { useQuery } from "@tanstack/react-query";

import { LoadFailed } from "#/components/load-failed.tsx";
import { EmailChangeForm } from "#/features/email-change/lib/email-change-form.tsx";
import { PendingEmailChange } from "#/features/email-change/lib/pending-email-change.tsx";
import { api } from "#/lib/api.ts";

/** Loaded apart from the Current User of the route: only this page needs the pending email. */
export function EmailSettingsPage(): ReactElement {
  const me = useQuery(api.sessions.me.queryOptions());

  return matchQuery(me, {
    Error: () => (
      <LoadFailed
        title="Could not load your email"
        retrying={me.isFetching}
        onRetry={async () => await me.refetch()}
      />
    ),
    Pending: () => (
      <>
        <output className="sr-only">Loading your email…</output>
        <Skeleton aria-hidden="true" className="h-48 rounded-xl" />
      </>
    ),
    Success: ({ data }) => (
      <>
        {data.pendingEmail !== null && <PendingEmailChange pendingEmail={data.pendingEmail} />}
        <EmailChangeForm currentEmail={data.email} />
      </>
    ),
  });
}
