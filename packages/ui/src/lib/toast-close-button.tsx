import type { ReactElement } from "react";

import { ToastClose } from "@ui-sdk/react/toast";
import { XIcon } from "lucide-react";

export function ToastCloseButton(): ReactElement {
  return (
    <ToastClose
      aria-label="Close"
      className="-m-1 rounded-md p-1 text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      <XIcon className="size-4" aria-hidden="true" />
    </ToastClose>
  );
}
