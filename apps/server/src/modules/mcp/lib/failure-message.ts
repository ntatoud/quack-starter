import {
  GrantNotFound,
  grantNotFoundMessage,
  PermissionNotGrantable,
  permissionNotGrantableMessage,
} from "@quack/contracts/grants/grant-errors";
import { Forbidden, forbiddenMessage } from "@quack/contracts/identity/identity-errors";
import { TodoNotFound, todoNotFoundMessage } from "@quack/contracts/todos/todo-errors";
import { Schema } from "effect";

/** What a tool failure says of a declared error: the text its message function gives, none for an error that has none. */
export function failureMessage(error: { readonly _tag: string }): string {
  if (Schema.is(Forbidden)(error)) {
    return forbiddenMessage(error);
  }

  if (Schema.is(TodoNotFound)(error)) {
    return todoNotFoundMessage(error);
  }

  if (Schema.is(GrantNotFound)(error)) {
    return grantNotFoundMessage(error);
  }

  if (Schema.is(PermissionNotGrantable)(error)) {
    return permissionNotGrantableMessage(error);
  }

  return "";
}
