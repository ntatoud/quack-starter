import type { ReactElement } from "react";

import { MenuItemIndicator } from "@ui-sdk/react/menu";
import { CheckIcon } from "lucide-react";

/** The check after the label of a chosen item. */
export function MenuEndIndicator(): ReactElement {
  return (
    <span className="pointer-events-none absolute right-2 flex items-center justify-center">
      <MenuItemIndicator>
        <CheckIcon aria-hidden="true" />
      </MenuItemIndicator>
    </span>
  );
}
