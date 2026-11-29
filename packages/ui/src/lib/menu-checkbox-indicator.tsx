import type { ReactElement } from "react";

import { MenuItemIndicator } from "@ui-sdk/react/menu";
import { CheckIcon } from "lucide-react";

/** The box before the label, shown unticked too: the item that holds it names the group `checkbox-item`, which colors the box once checked. */
export function MenuCheckboxIndicator(): ReactElement {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute left-1.5 flex size-4 items-center justify-center rounded-[4px] border border-input group-data-checked/checkbox-item:border-primary group-data-checked/checkbox-item:bg-primary group-data-checked/checkbox-item:text-primary-foreground"
    >
      <MenuItemIndicator className="flex">
        <CheckIcon aria-hidden="true" className="size-3" />
      </MenuItemIndicator>
    </span>
  );
}
