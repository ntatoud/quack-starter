import { Api } from "@quack/contracts/api";
import { CurrentUser } from "@quack/contracts/identity/authentication";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";

import { Todos } from "#/modules/todos/lib/todos.ts";

export const TodosHandlers = HttpApiBuilder.group(
  Api,
  "todos",
  Effect.fn(function* (handlers) {
    const todos = yield* Todos;
    const owner = CurrentUser.pipe(Effect.map(({ id }) => id));

    return handlers.handleAll({
      list: () => owner.pipe(Effect.flatMap(todos.list)),
      create: ({ payload }) => owner.pipe(Effect.flatMap((id) => todos.create(id, payload.title))),
      complete: ({ params }) => owner.pipe(Effect.flatMap((id) => todos.complete(id, params.id))),
      remove: ({ params }) => owner.pipe(Effect.flatMap((id) => todos.remove(id, params.id))),
    });
  }),
);
