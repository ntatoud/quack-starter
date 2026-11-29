import type { ReactElement } from "react";
import { Schema } from "effect";

import { schemaFormOptions } from "#/schema-form-options.ts";
import { useAppForm } from "#/use-app-form.ts";
import type { FieldComponents } from "#/use-app-form.ts";

const Name = Schema.Struct({
  name: Schema.String.check(Schema.isNonEmpty({ message: "Name is required" })),
});

function ignore(): void {
  // Submits nowhere: the tests that leave out `onSubmit` check the form, not what it sends.
}

export function NameForm({
  onSubmit = ignore,
  size = "md",
  labelClassName,
}: Readonly<{
  onSubmit?: () => void | Promise<void>;
  size?: "sm" | "md" | "lg";
  labelClassName?: string;
}>): ReactElement {
  const form = useAppForm({ ...schemaFormOptions(Name, { name: "" }), onSubmit });

  function renderName(field: FieldComponents): ReactElement {
    return (
      <field.Root size={size}>
        <field.Label className={labelClassName}>Name</field.Label>
        <field.Text />
      </field.Root>
    );
  }

  return (
    <form.AppForm>
      <form.Root className="flex w-80 flex-col gap-2 p-4">
        <form.AppField name="name">{renderName}</form.AppField>
        <form.SubmitButton size={size}>Save</form.SubmitButton>
      </form.Root>
    </form.AppForm>
  );
}
