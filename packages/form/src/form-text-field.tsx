import { Input } from "@quack/ui/components/input";
import type { ComponentProps, ReactElement } from "react";

import { FieldControlError } from "#/field-control-error.tsx";
import { useFieldControl } from "#/use-field-control.ts";

export function FormTextField({
  autoComplete,
  disabled,
  placeholder,
  type,
  "aria-label": ariaLabel,
}: Pick<
  ComponentProps<typeof Input>,
  "autoComplete" | "disabled" | "placeholder" | "type" | "aria-label"
>): ReactElement {
  const control = useFieldControl();
  const { field, id, size, invalid, describedBy } = control;

  return (
    <>
      <Input
        autoComplete={autoComplete}
        disabled={disabled}
        placeholder={placeholder}
        type={type}
        aria-label={ariaLabel}
        id={id}
        name={field.name}
        size={size}
        value={field.state.value}
        onValueChange={field.handleChange}
        onBlur={field.handleBlur}
        aria-invalid={invalid}
        aria-describedby={describedBy}
      />
      <FieldControlError control={control} />
    </>
  );
}
