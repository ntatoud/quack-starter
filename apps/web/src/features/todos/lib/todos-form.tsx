import type { ReactElement } from "react";
import { schemaFormOptions } from "@quack/form/schema-form-options";
import { orSubmitFailed } from "@quack/form/submit-failed";
import { useAppForm } from "@quack/form/use-app-form";
import { useMutation } from "@tanstack/react-query";
import { TodoTitle } from "@quack/contracts/todos/todo";
import { Equal, Schema } from "effect";

import { api } from "#/lib/api.ts";
import { invalidating } from "#/lib/invalidate-queries.ts";

const invalidateTodos = invalidating(api.todos.key());

/** Trimmed first: surrounding whitespace is not a mistake to report. */
const TodoDraft = Schema.Struct({
  title: Schema.Trim.pipe(Schema.decodeTo(TodoTitle)),
});

const decodeTodoDraft = Schema.decodeSync(TodoDraft);
const emptyTodoDraft: typeof TodoDraft.Encoded = { title: "" };

export function TodosForm(): ReactElement {
  const createTodo = useMutation(api.todos.create.mutationOptions(invalidateTodos));

  const form = useAppForm({
    ...schemaFormOptions(TodoDraft, emptyTodoDraft),
    onSubmit: async ({ value, formApi }) => {
      await orSubmitFailed(
        createTodo.mutateAsync({ payload: decodeTodoDraft(value) }),
        "Could not add the todo. Try again.",
      );

      // What was typed meanwhile becomes the value, not the new default.
      if (Equal.equals(formApi.state.values, value)) {
        formApi.reset(emptyTodoDraft, { keepDefaultValues: true });
      } else {
        formApi.reset(formApi.state.values, { keepDefaultValues: true });
      }
    },
  });

  return (
    <form.AppForm>
      <form.Root className="flex flex-col gap-2">
        <div className="flex items-start gap-2">
          <form.AppField name="title">
            {(field) => (
              <field.Root>
                <field.Label className="sr-only">New todo</field.Label>
                <field.Text placeholder="What needs doing?" />
              </field.Root>
            )}
          </form.AppField>
          <form.SubmitButton>Add</form.SubmitButton>
        </div>
        {/* The list is not announced when it changes, so a screen reader hears the success here. */}
        <output className="sr-only">
          {createTodo.isSuccess && `Added ${createTodo.data.title}`}
        </output>
      </form.Root>
    </form.AppForm>
  );
}
