import { UserId } from "@quack/contracts/identity/user";
import { Todo, TodoId } from "@quack/contracts/todos/todo";
import type { TodoTitle } from "@quack/contracts/todos/todo";
import { TodoNotFound } from "@quack/contracts/todos/todo-errors";
import { executor } from "@quack/effect-kysely/kysely";
import { NodeCrypto } from "@effect/platform-node";
import { Context, DateTime, Effect, Layer, Schema, SchemaTransformation } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlSchema } from "effect/sql";

import { db, isStorableId } from "#/database/db.ts";

const TodoRow = Schema.Struct({
  completed: Schema.Boolean,
  createdAt: Schema.DateTimeUtcFromDate,
  id: TodoId,
  ownerId: UserId,
  title: Todo.fields.title,
}).pipe(
  Schema.decodeTo(
    Schema.toType(Todo),
    SchemaTransformation.transform({ decode: (row) => Todo.make(row), encode: (todo) => todo }),
  ),
);

const OwnedTodo = Schema.Struct({ id: TodoId, ownerId: UserId });

// A service rather than plain query functions: its Layer takes the database once, so the handlers do not
// require `SqlClient` on every request.
export class Todos extends Context.Service<
  Todos,
  {
    readonly list: (ownerId: UserId) => Effect.Effect<readonly Todo[]>;
    readonly create: (ownerId: UserId, title: TodoTitle) => Effect.Effect<Todo>;
    readonly complete: (ownerId: UserId, id: TodoId) => Effect.Effect<Todo, TodoNotFound>;
    readonly remove: (ownerId: UserId, id: TodoId) => Effect.Effect<void, TodoNotFound>;
  }
>()("@quack/server/todos/Todos") {
  public static readonly layer = Layer.effect(
    Todos,
    Effect.gen(function* layer() {
      const execute = yield* executor;
      const random = yield* SecureRandom.SecureRandom;

      const list = SqlSchema.findAll({
        Request: UserId,
        Result: TodoRow,
        execute: (ownerId) =>
          execute(
            db
              .selectFrom("todos")
              .selectAll()
              .where("ownerId", "=", ownerId)
              .orderBy("createdAt")
              .orderBy("id"),
          ),
      });

      const insert = SqlSchema.void({
        Request: TodoRow,
        execute: (row) => execute(db.insertInto("todos").values(row)),
      });

      // One statement: completing a completed Todo changes nothing, and another Owner's is not found.
      const complete = SqlSchema.findOneOption({
        Request: OwnedTodo,
        Result: TodoRow,
        execute: ({ ownerId, id }) =>
          execute(
            db
              .updateTable("todos")
              .set({ completed: true })
              .where("ownerId", "=", ownerId)
              .where("id", "=", id)
              .returningAll(),
          ),
      });

      const remove = SqlSchema.findAll({
        Request: OwnedTodo,
        Result: Schema.Struct({ id: TodoId }),
        execute: ({ ownerId, id }) =>
          execute(
            db
              .deleteFrom("todos")
              .where("ownerId", "=", ownerId)
              .where("id", "=", id)
              .returning("id"),
          ),
      });

      return Todos.of({
        complete: Effect.fn("Todos.complete")(function* completeTodo(ownerId, id) {
          if (!isStorableId(id)) return yield* Effect.fail(TodoNotFound.make({ id }));

          const completed = yield* complete({ id, ownerId }).pipe(Effect.orDie);

          return yield* Effect.fromOption(completed).pipe(
            Effect.mapError(() => TodoNotFound.make({ id })),
          );
        }),
        create: Effect.fn("Todos.create")(function* create(ownerId, title) {
          const todo = Todo.make({
            completed: false,
            createdAt: yield* DateTime.now,
            id: TodoId.make(yield* random.uuidV4()),
            ownerId,
            title,
          });

          yield* insert(todo).pipe(Effect.orDie);

          return todo;
        }),
        list: Effect.fn("Todos.list")((ownerId) => list(ownerId).pipe(Effect.orDie)),
        remove: Effect.fn("Todos.remove")(function* removeTodo(ownerId, id) {
          if (!isStorableId(id)) return yield* Effect.fail(TodoNotFound.make({ id }));

          const removed = yield* remove({ id, ownerId }).pipe(Effect.orDie);

          if (removed.length === 0) {
            return yield* Effect.fail(TodoNotFound.make({ id }));
          }

          return yield* Effect.void;
        }),
      });
    }),
  ).pipe(Layer.provide(NodeCrypto.layerSecureRandom));
}
