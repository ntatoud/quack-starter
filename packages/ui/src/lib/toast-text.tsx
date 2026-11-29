import type { ReactElement } from "react";

import { ToastDescription, ToastTitle } from "@ui-sdk/react/toast";

export function ToastText(): ReactElement {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <ToastTitle className="font-medium" />
      <ToastDescription className="text-muted-foreground" />
    </div>
  );
}
