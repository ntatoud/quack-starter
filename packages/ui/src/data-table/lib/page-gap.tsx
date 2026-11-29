import type { ReactElement } from "react";
import { MoreHorizontalIcon } from "lucide-react";

/** The ellipsis that stands for the pages left out of the list. */
export function PageGap(): ReactElement {
  return (
    <li>
      <span aria-hidden className="flex h-8 w-4 items-center justify-center">
        <MoreHorizontalIcon className="size-4" />
      </span>
    </li>
  );
}
