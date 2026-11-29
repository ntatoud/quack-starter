import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@quack/ui/components/empty";
import { Button } from "@quack/ui/components/button";
import { Skeleton } from "@quack/ui/components/skeleton";
import { matchQuery } from "@quack/ui-state/ui-state";
import { useQuery } from "@tanstack/react-query";
import { Array as Arr, Option } from "effect";
import { ListTodoIcon } from "lucide-react";

import { LoadFailed } from "#/components/load-failed.tsx";
import { TodoItem } from "#/features/todos/lib/todo-item.tsx";
import { api } from "#/lib/api.ts";

export function TodosList(): React.JSX.Element {
  const todos = useQuery(api.todos.list.queryOptions());

  return matchQuery(todos, {
    Error: () => (
      <LoadFailed
        title="Could not load your todos"
        retrying={todos.isFetching}
        onRetry={async () => await todos.refetch()}
      />
    ),
    // The skeletons are hidden from a screen reader, which hears the status instead.
    Pending: () => (
      <>
        <output className="sr-only">Loading todos…</output>
        <ul className="divide-y rounded-xl border" aria-hidden="true">
          {[0, 1, 2].map((row) => (
            <li key={row} className="flex h-11 items-center gap-3 px-5">
              <Skeleton className="size-4" />
              <Skeleton className="h-4 w-1/2" />
            </li>
          ))}
        </ul>
      </>
    ),
    Success: ({ data, refreshError }) => (
      <div className="flex flex-col gap-4">
        {Option.isSome(refreshError) && (
          <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
            <span>Could not refresh your todos.</span>
            <Button
              variant="link"
              size="sm"
              className="h-auto p-0 text-sm"
              disabled={todos.isFetching}
              onClick={async () => {
                await todos.refetch();
              }}
            >
              Try again
            </Button>
          </p>
        )}
        {Arr.isReadonlyArrayEmpty(data) && (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ListTodoIcon />
              </EmptyMedia>
              <EmptyTitle>No todos yet</EmptyTitle>
              <EmptyDescription>Add your first one above.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        {Arr.isReadonlyArrayNonEmpty(data) && (
          <ul className="divide-y rounded-xl border">
            {data.map((todo) => (
              <TodoItem key={todo.id} todo={todo} />
            ))}
          </ul>
        )}
      </div>
    ),
  });
}
