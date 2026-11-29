import type { ComponentProps, MouseEvent, MouseEventHandler, ReactElement } from "react";
import type { VariantProps } from "class-variance-authority";

import { cn } from "cn";

import { buttonVariants } from "@quack/ui/components/button";

/**
 * A plain `<a>` with the look of a button, for a link that knows no router: its `href` and `onClick` come from
 * elsewhere, such as a store of `DataTable`. For a link of the app's routes, use `ButtonLink`. It stays an `<a>`, so
 * assistive tech announces a link. A disabled one has no `href` and does nothing on a click, and keeps the role of a
 * link through `role`.
 */
function linkProps(
  disabled: boolean,
  href: string | undefined,
  onClick: MouseEventHandler<HTMLAnchorElement> | undefined,
): ComponentProps<"a"> {
  if (!disabled) return { href, onClick };

  return {
    "aria-disabled": true,
    onClick: (event: MouseEvent<HTMLAnchorElement>) => {
      event.preventDefault();
    },
    role: "link",
  };
}

export function AnchorButton({
  className,
  variant,
  size,
  disabled = false,
  href,
  onClick,
  children,
  ...props
}: ComponentProps<"a"> &
  VariantProps<typeof buttonVariants> & { disabled?: boolean }): ReactElement {
  return (
    <a
      data-slot="button"
      className={cn(buttonVariants({ size, variant }), className)}
      {...props}
      {...linkProps(disabled, href, onClick)}
    >
      <span className="flex min-w-0 flex-1 items-center justify-center">{children}</span>
    </a>
  );
}
