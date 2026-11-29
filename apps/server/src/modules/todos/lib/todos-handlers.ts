import { Api } from "@quack/contracts/api";
import { CurrentUser } from "@quack/contracts/identity/current-user";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Todos } from "#/modules/todos/lib/todos.ts";

export const TodosHandlers = HttpApiBuilder.group(
  Api,
  "todos",
  Effect.fn(function* TodosHandlers(handlers) {
    const todos = yield* Todos;
    const owner = CurrentUser.pipe(Effect.map(({ id }) => id));

    return handlers.handleAll({
      complete: ({ params }) => owner.pipe(Effect.flatMap((id) => todos.complete(id, params.id))),
      create: ({ payload }) => owner.pipe(Effect.flatMap((id) => todos.create(id, payload.title))),
      list: () => owner.pipe(Effect.flatMap(todos.list)),
      remove: ({ params }) => owner.pipe(Effect.flatMap((id) => todos.remove(id, params.id))),
    });
  }),
);
