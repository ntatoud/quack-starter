import type { ReactElement } from "react";
import { cn } from "cn";

declare module "react" {
  // A style prop carries the custom properties a class reads, as `--sidebar-width`: the components of the package
  // set them through it.
  interface CSSProperties {
    [variable: `--${string}`]: string | number | undefined;
  }
}

function Skeleton({ className, ...props }: React.ComponentProps<"div">): ReactElement {
  return (
    <div
      data-slot="skeleton"
      className={cn("animate-pulse rounded-md bg-muted motion-reduce:animate-none", className)}
      {...props}
    />
  );
}

export { Skeleton };
