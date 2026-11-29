import type { ReactElement } from "react";

import { SheetDescription, SheetHeader, SheetTitle } from "@quack/ui/components/sheet";

const title = "Sidebar";
const description = "Displays the mobile sidebar.";

export function SidebarMobileHeader(): ReactElement {
  return (
    <SheetHeader className="sr-only">
      <SheetTitle>{title}</SheetTitle>
      <SheetDescription>{description}</SheetDescription>
    </SheetHeader>
  );
}
