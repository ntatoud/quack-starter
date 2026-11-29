import type { ReactElement } from "react";

import { DrawerClose } from "@ui-sdk/react/drawer";
import { XIcon } from "lucide-react";

import { Button } from "@quack/ui/components/button";

const closeLabel = "Close";

export function SheetCloseButton(): ReactElement {
  return (
    <DrawerClose
      render={<Button variant="ghost" className="absolute top-3 right-3" size="icon-sm" />}
    >
      <XIcon />
      <span className="sr-only">{closeLabel}</span>
    </DrawerClose>
  );
}
