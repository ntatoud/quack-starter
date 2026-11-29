import { SelectContent, SelectItem } from "@quack/ui/components/select";
import type { ReactElement } from "react";

import type { FieldOption } from "#/field-option.ts";

export function FormSelectOptions({
  options,
}: Readonly<{ options: readonly FieldOption[] }>): ReactElement {
  return (
    <SelectContent>
      {options.map((option) => (
        <SelectItem key={option.value} value={option.value}>
          {option.label}
        </SelectItem>
      ))}
    </SelectContent>
  );
}
