"use client";

import type { ComponentProps, ReactElement } from "react";

import {
  PopoverContent as PopoverContentPrimitive,
  PopoverDescription as PopoverDescriptionPrimitive,
  PopoverTitle as PopoverTitlePrimitive,
} from "@ui-sdk/react/popover";
import { cn } from "cn";

function PopoverContent({
  className,
  ...props
}: Omit<ComponentProps<typeof PopoverContentPrimitive>, "className"> & {
  className?: string | undefined;
}): ReactElement {
  return (
    <PopoverContentPrimitive
      className={cn(
        "z-50 flex w-72 origin-(--transform-origin) flex-col gap-2.5 rounded-lg bg-popover p-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden transition-[opacity,scale] duration-100 data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0",
        className,
      )}
      {...props}
    />
  );
}

function PopoverHeader({ className, ...props }: ComponentProps<"div">): ReactElement {
  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-0.5 text-sm", className)}
      {...props}
    />
  );
}

function PopoverTitle({
  className,
  ...props
}: Omit<ComponentProps<typeof PopoverTitlePrimitive>, "className"> & {
  className?: string | undefined;
}): ReactElement {
  return <PopoverTitlePrimitive className={cn("font-medium", className)} {...props} />;
}

function PopoverDescription({
  className,
  ...props
}: Omit<ComponentProps<typeof PopoverDescriptionPrimitive>, "className"> & {
  className?: string | undefined;
}): ReactElement {
  return (
    <PopoverDescriptionPrimitive className={cn("text-muted-foreground", className)} {...props} />
  );
}

export { PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle };

export { Popover, PopoverClose, PopoverTrigger } from "@ui-sdk/react/popover";
