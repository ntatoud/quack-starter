import type { ReactElement } from "react";
import type { Todo } from "@quack/contracts/todos/todo";
import { Button } from "@quack/ui/components/button";
import { Checkbox } from "@quack/ui/components/checkbox";
import { useMutation } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";

import { todoItemMachine } from "#/features/todos/lib/todo-item-machine.ts";
import { api } from "#/lib/api.ts";
import { invalidating } from "#/lib/invalidate-queries.ts";
import { useFsm } from "#/lib/use-fsm.ts";

const failureMessage = {
  complete: "Could not complete this todo. Try again.",
  remove: "Could not remove this todo. Try again.",
};

function titleClassName(completed: boolean): string {
  if (completed) return "text-sm wrap-anywhere text-muted-foreground line-through";

  return "text-sm wrap-anywhere";
}

export function TodoItem({ todo }: Readonly<{ todo: Todo }>): ReactElement {
  const [state, send] = useFsm(todoItemMachine);
  const invalidateTodos = invalidating(api.todos.key());

  const completeTodo = useMutation(api.todos.complete.mutationOptions(invalidateTodos));
  const removeTodo = useMutation(api.todos.remove.mutationOptions(invalidateTodos));

  const settled = {
    onError: (): void => {
      send({ type: "failed" });
    },
    onSuccess: (): void => {
      send({ type: "succeeded" });
    },
  };

  const busy = state.value === "completing" || state.value === "removing";

  return (
    <li className="group/todo flex items-center gap-3 py-3 pr-3 pl-5" aria-busy={busy}>
      <Checkbox
        checked={todo.completed}
        disabled={todo.completed || busy}
        onCheckedChange={() => {
          if (send({ type: "complete" })) completeTodo.mutate({ params: { id: todo.id } }, settled);
        }}
        aria-label={`Complete ${todo.title}`}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className={titleClassName(todo.completed)}>{todo.title}</span>
        {state.value === "failed" && (
          <span role="alert" className="text-sm text-destructive">
            {failureMessage[state.context.failedTo]}
          </span>
        )}
      </div>
      {/* Hidden until hover only on a wide screen with a mouse: a touch screen would never show it, and a phone's layout,
          also seen in a narrow window or a browser's device mode that keeps the mouse, always shows it. */}
      {/* `-my-1`: the title sets the height of the row, not the button. */}
      <Button
        variant="ghost"
        size="icon-sm"
        className="-my-1 md:pointer-fine:opacity-0 md:pointer-fine:group-focus-within/todo:opacity-100 md:pointer-fine:group-hover/todo:opacity-100"
        disabled={busy}
        onClick={() => {
          if (send({ type: "remove" })) removeTodo.mutate({ params: { id: todo.id } }, settled);
        }}
        aria-label={`Remove ${todo.title}`}
      >
        <Trash2Icon />
      </Button>
    </li>
  );
}
