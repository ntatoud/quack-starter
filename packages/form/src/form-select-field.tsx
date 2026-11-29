import type { ReactElement } from "react";
import { Select, SelectTrigger, SelectValue } from "@quack/ui/components/select";
import { cn } from "cn";

import type { FieldOption } from "#/field-option.ts";
import { textSize } from "#/size.ts";
import { FieldControlError } from "#/field-control-error.tsx";
import { FormSelectOptions } from "#/form-select-options.tsx";
import { useFieldControl } from "#/use-field-control.ts";

// Hoisted: the trigger already sits two levels deep in the field.
const selectedValue = <SelectValue />;

function itemsOf(options: readonly FieldOption[], noneLabel: string | undefined): FieldOption[] {
  if (noneLabel === undefined) return [...options];

  return [{ label: noneLabel, value: "" }, ...options];
}

// `ui-sdk` calls `null` the value of nothing chosen. With a none option the field's `""` is that option's value.
function selectedOf(value: string, noneLabel: string | undefined): string | null {
  if (value === "" && noneLabel === undefined) return null;

  return value;
}

/** Over a dozen options, prefer `field.Combobox`, which searches them. */
export function FormSelectField({
  options,
  placeholder = "",
  noneLabel,
}: Readonly<{
  options: readonly FieldOption[];
  placeholder?: string;
  /** The option that chooses nothing, for a field that may stay empty. */
  noneLabel?: string;
}>): ReactElement {
  const control = useFieldControl();
  const { field, id, size, invalid, describedBy } = control;

  const items = itemsOf(options, noneLabel);

  return (
    <>
      <Select
        items={items}
        value={selectedOf(field.state.value, noneLabel)}
        onValueChange={(value) => {
          field.handleChange(value ?? "");
        }}
        placeholder={placeholder}
        name={field.name}
        // The trigger loses the focus to the list it opens: the field is touched when the list closes.
        onOpenChange={(open) => {
          if (!open) field.handleBlur();
        }}
      >
        <SelectTrigger
          id={id}
          size={size}
          // As tall a text as an input next to it, which is 16px on a touch screen.
          // oxlint-disable-next-line shadcn/require-static-classes -- the linter reads no import; textSize is a map of static classes
          className={cn("w-full", textSize[size], "pointer-coarse:text-base")}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        >
          {selectedValue}
        </SelectTrigger>
        <FormSelectOptions options={items} />
      </Select>
      <FieldControlError control={control} />
    </>
  );
}
