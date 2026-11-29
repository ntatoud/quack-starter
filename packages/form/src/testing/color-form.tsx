import type { ReactElement } from "react";
import { Schema, SchemaTransformation } from "effect";

import { schemaFormOptions } from "#/schema-form-options.ts";
import { useAppForm } from "#/use-app-form.ts";
import type { FieldComponents } from "#/use-app-form.ts";

const ColorLiteral = Schema.Literals(["red", "blue", "green"]);

const ChosenColor = ColorLiteral.annotate({ message: "Choose a color" });

const Color = Schema.Struct({
  color: Schema.String.pipe(Schema.decodeTo(ChosenColor)),
});

const NullableText = Schema.NullOr(Schema.String);

const NullableColor = Schema.NullOr(ColorLiteral);

const emptyAsNull = SchemaTransformation.transform<string | null, string>({
  decode: (color) => {
    if (color === "") return null;

    return color;
  },
  encode: (color) => color ?? "",
});

const OptionalColor = Schema.Struct({
  color: Schema.String.pipe(
    Schema.decodeTo(NullableText, emptyAsNull),
    Schema.decodeTo(NullableColor),
  ),
});

const decodeOptionalColor = Schema.decodeSync(OptionalColor);

const colors = [
  { label: "Red", value: "red" },
  { label: "Blue", value: "blue" },
  { label: "Green", value: "green" },
];

function ignore(): void {
  // Submits nowhere: the tests that leave out `onSubmit` check the form, not what it sends.
}

export function ColorForm({
  control,
  onSubmit = ignore,
}: Readonly<{
  control: "Select" | "Combobox";
  onSubmit?: (color: string) => void;
}>): ReactElement {
  const form = useAppForm({
    ...schemaFormOptions(Color, { color: "" }),
    onSubmit: ({ value }) => {
      onSubmit(value.color);
    },
  });

  function renderColor(field: FieldComponents): ReactElement {
    return (
      <field.Root>
        <field.Label>Color</field.Label>
        <field.Description>Your favorite.</field.Description>
        {control === "Select" && <field.Select options={colors} placeholder="Choose a color" />}
        {control === "Combobox" && <field.Combobox options={colors} placeholder="Search a color" />}
      </field.Root>
    );
  }

  return (
    <form.AppForm>
      <form.Root className="flex w-80 flex-col gap-2 p-4">
        <form.AppField name="color">{renderColor}</form.AppField>
        <form.SubmitButton>Save</form.SubmitButton>
      </form.Root>
    </form.AppForm>
  );
}

/** A form of a color that may stay empty: `field.Select` offers "No color", `field.Combobox` a Clear button. */
export function OptionalColorForm({
  control,
  initial = "",
  onSubmit,
}: Readonly<{
  control: "Select" | "Combobox";
  initial?: string;
  onSubmit: (color: string | null) => void;
}>): ReactElement {
  const form = useAppForm({
    ...schemaFormOptions(OptionalColor, { color: initial }),
    onSubmit: ({ value }) => {
      onSubmit(decodeOptionalColor(value).color);
    },
  });

  function renderColor(field: FieldComponents): ReactElement {
    return (
      <field.Root>
        <field.Label>Color</field.Label>
        {control === "Select" && (
          <field.Select options={colors} placeholder="Choose a color" noneLabel="No color" />
        )}
        {control === "Combobox" && (
          <field.Combobox options={colors} placeholder="Search a color" clearable />
        )}
      </field.Root>
    );
  }

  return (
    <form.AppForm>
      <form.Root className="flex w-80 flex-col gap-2 p-4">
        <form.AppField name="color">{renderColor}</form.AppField>
        <form.SubmitButton>Save</form.SubmitButton>
      </form.Root>
    </form.AppForm>
  );
}
