import type { ReactElement } from "react";
import { Button } from "@quack/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@quack/ui/components/empty";
import type { QueryObserverResult } from "@tanstack/react-query";

export function LoadFailed({
  title,
  retrying,
  onRetry,
}: Readonly<{
  title: string;
  retrying: boolean;
  // A query's `refetch`, whose promise never rejects: the query shows a failure itself.
  onRetry: () => Promise<QueryObserverResult<unknown, unknown>>;
}>): ReactElement {
  return (
    <Empty className="border border-dashed">
      <EmptyHeader role="alert">
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>Check your connection and try again.</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Button variant="outline" size="sm" disabled={retrying} onClick={onRetry}>
          Try again
        </Button>
      </EmptyContent>
    </Empty>
  );
}
