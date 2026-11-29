import {
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
} from "@quack/ui/components/combobox";
import type { ReactElement } from "react";

import type { FieldOption } from "#/field-option.ts";

export function FormComboboxOptions({
  options,
  empty,
}: Readonly<{ options: readonly FieldOption[]; empty: string }>): ReactElement {
  return (
    <ComboboxContent>
      <ComboboxEmpty>{empty}</ComboboxEmpty>
      <ComboboxList>
        {options.map((option) => (
          <ComboboxItem key={option.value} value={option.value} label={option.label}>
            {option.label}
          </ComboboxItem>
        ))}
      </ComboboxList>
    </ComboboxContent>
  );
}
