import { Schema } from "effect";

import { TodoId } from "#/todos/todo.ts";

export const TodoNotFound = Schema.TaggedStruct("TodoNotFound", {
  id: TodoId,
});

export type TodoNotFound = typeof TodoNotFound.Type;

export function todoNotFoundMessage(error: TodoNotFound): string {
  return `No Todo has the id ${error.id}`;
}
