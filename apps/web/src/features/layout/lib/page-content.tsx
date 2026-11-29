import { cn } from "cn";
import type { ComponentProps, ReactElement } from "react";

/** What a page shows under its `PageHeader`, as far from the edges as the header is. */
export function PageContent({
  className,
  children,
}: Pick<ComponentProps<"div">, "className" | "children">): ReactElement {
  return (
    <div className={cn("mx-auto flex w-full flex-col gap-4 p-4 md:p-6", className)}>{children}</div>
  );
}
