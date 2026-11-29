import type { ReactElement } from "react";
import { Switch } from "@quack/ui/components/switch";

import { FieldControlError } from "#/field-control-error.tsx";
import type { Size } from "#/size.ts";
import { useFieldControl } from "#/use-field-control.ts";

// The switch comes in two sizes: an `lg` field holds the default one.
const switchSize = { lg: "default", md: "default", sm: "sm" } as const satisfies Record<
  Size,
  "default" | "sm"
>;

/** A choice that is on or off, of a boolean field. */
export function FormSwitchField(): ReactElement {
  const control = useFieldControl<boolean>();
  const { field, id, size, invalid, describedBy } = control;

  return (
    <>
      <Switch
        id={id}
        name={field.name}
        size={switchSize[size]}
        checked={field.state.value}
        onCheckedChange={(checked) => {
          field.handleChange(checked);
        }}
        onBlur={field.handleBlur}
        aria-invalid={invalid}
        aria-describedby={describedBy}
      />
      <FieldControlError control={control} />
    </>
  );
}
