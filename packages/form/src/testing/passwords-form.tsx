import type { ReactElement } from "react";
import { Schema } from "effect";

import { schemaFormOptions } from "#/schema-form-options.ts";
import { useAppForm } from "#/use-app-form.ts";
import type { FieldComponents } from "#/use-app-form.ts";

const Passwords = Schema.Struct({
  confirmation: Schema.String,
  password: Schema.String,
}).check(
  Schema.makeFilter(({ password, confirmation }) => password === confirmation, {
    message: "Passwords must match",
  }),
);

function renderPassword(field: FieldComponents): ReactElement {
  return (
    <field.Root>
      <field.Label>Password</field.Label>
      <field.Text />
    </field.Root>
  );
}

function renderConfirmation(field: FieldComponents): ReactElement {
  return (
    <field.Root>
      <field.Label>Confirmation</field.Label>
      <field.Text />
    </field.Root>
  );
}

function ignore(): void {
  // Submits nowhere: the tests that leave out `onSubmit` check the form, not what it sends.
}

/** Its schema has an issue of the form itself, not of one field: the two passwords differ. */
export function PasswordsForm({
  onSubmit = ignore,
  password = "",
}: Readonly<{
  onSubmit?: () => void | Promise<void>;
  password?: string;
}>): ReactElement {
  const form = useAppForm({
    ...schemaFormOptions(Passwords, { confirmation: "", password }),
    onSubmit,
  });

  return (
    <form.AppForm>
      <form.Root className="flex w-80 flex-col gap-2 p-4">
        <form.AppField name="password">{renderPassword}</form.AppField>
        <form.AppField name="confirmation">{renderConfirmation}</form.AppField>
        <form.SubmitButton>Save</form.SubmitButton>
        <button
          type="button"
          onClick={() => {
            form.reset();
          }}
        >
          Clear
        </button>
      </form.Root>
    </form.AppForm>
  );
}
