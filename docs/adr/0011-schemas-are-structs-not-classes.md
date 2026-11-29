# 0011: Schemas are structs, not classes

Accepted, 2026-11-29. After the cookout (mattpocock/cookout), which defines no schema class.

## Context

`Schema.Class` held the data (`User`, `Todo`, `Grant`...) and `Schema.TaggedError` the errors. Each class carried a branded `Self` type, a constructor called with `new`, and for an error a `message` getter. The stricter lint of #317 refused several classes in one file (`max-classes-per-file`), and splitting the errors one per file to satisfy it scattered modules that belong together.

## Decision

- **Data is a `Schema.Struct`**, an error a `Schema.TaggedStruct`. Each is exported with its type under one name, so an import brings both.
- **A value is built with `X.make({...})`**, or is a plain object that has the type. Nothing is `new`.
- **An error is failed as a value**: `Effect.fail(UserNotFound.make({ id }))`. It is matched by its `_tag` (`Effect.catchTag`, a tagged union) or by `Schema.is(UserNotFound)`, never `instanceof`. An `HttpApi` endpoint declares it as before, with `HttpApiSchema.status(...)`, and the client decodes it to the same plain object.
- **An error's text is a function** next to its schema, `forbiddenMessage(error)`, called where the text is shown or logged: the MCP tool failure (`modules/mcp/lib/failure-message.ts`), a launcher's last words, a test. A plain object has no `message` getter, so `Cause.pretty` prints its JSON unless the caller gives the text.
- The errors fold back into one file per context (`identity-errors.ts`, `user-errors.ts`...).
- Out of scope: `Context.Service` classes, and the `Error` subclasses of `@quack/form`.

## Consequences

- Data has no nominal brand: two structs of the same fields are one type, and a `User` is any object of its shape.
- A message is not carried by the error: whoever shows it must call its function, and an error with none shows no text.
- No class is left for `max-classes-per-file` to count in the schemas.
