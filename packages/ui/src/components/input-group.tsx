import type { ComponentProps, ReactElement } from "react";
import { InputGroup as InputGroupPrimitive } from "@ui-sdk/react/input";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { cn } from "cn";

import { Button } from "@quack/ui/components/button";
import { Input, inputVariants } from "@quack/ui/components/input";
import { Textarea } from "@quack/ui/components/textarea";

// The heights of the Input and Button sizes, so a group lines up with them.
// The group sets `data-size`: its input, addons, texts, and buttons size themselves from it.
const inputGroupVariants = cva("", {
  defaultVariants: { size: "md" },
  variants: {
    size: {
      lg: "h-9",
      md: "h-8",
      sm: "h-7",
    },
  },
});

function InputGroup({
  className,
  size = "md",
  ...props
}: Omit<ComponentProps<typeof InputGroupPrimitive>, "className"> & {
  className?: string | undefined;
  size?: NonNullable<VariantProps<typeof inputGroupVariants>["size"]>;
}): ReactElement {
  return (
    <InputGroupPrimitive
      data-size={size}
      role="group"
      className={cn(
        inputGroupVariants({ size }),
        "group/input-group relative flex w-full min-w-0 items-center rounded-lg border border-input transition-colors outline-none in-data-[slot=combobox-content]:focus-within:border-inherit in-data-[slot=combobox-content]:focus-within:ring-0 has-disabled:bg-input/50 has-disabled:opacity-50 has-[input:focus-visible,textarea:focus-visible]:border-ring has-[input:focus-visible,textarea:focus-visible]:ring-3 has-[input:focus-visible,textarea:focus-visible]:ring-ring/50 has-[[data-slot][aria-invalid=true]]:border-destructive has-[[data-slot][aria-invalid=true]]:ring-3 has-[[data-slot][aria-invalid=true]]:ring-destructive/20 has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>textarea]:h-auto dark:bg-input/30 dark:has-disabled:bg-input/80 dark:has-[[data-slot][aria-invalid=true]]:ring-destructive/40 has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=inline-end]]:[&>input]:pr-1.5 has-[>[data-align=inline-start]]:[&>input]:pl-1.5",
        className,
      )}
      {...props}
    />
  );
}

const inputGroupAddonVariants = cva(
  "flex h-auto cursor-text items-center justify-center gap-2 py-1.5 text-sm font-medium text-muted-foreground select-none group-data-[disabled=true]/input-group:opacity-50 group-data-[size=sm]/input-group:text-[0.8rem] [&>kbd]:rounded-[calc(var(--radius)-5px)] [&>svg:not([class*='size-'])]:size-4 group-data-[size=sm]/input-group:[&>svg:not([class*='size-'])]:size-3.5",
  {
    defaultVariants: {
      align: "inline-start",
    },
    variants: {
      align: {
        "block-end":
          "order-last w-full justify-start px-2.5 pb-2 group-has-[>input]/input-group:pb-2 [.border-t]:pt-2",
        "block-start":
          "order-first w-full justify-start px-2.5 pt-2 group-has-[>input]/input-group:pt-2 [.border-b]:pb-2",
        "inline-end": "order-last pr-2 has-[>button]:mr-[-0.3rem] has-[>kbd]:mr-[-0.15rem]",
        "inline-start": "order-first pl-2 has-[>button]:ml-[-0.3rem] has-[>kbd]:ml-[-0.15rem]",
      },
    },
  },
);

function InputGroupAddon({
  className,
  align = "inline-start",
  ...props
}: ComponentProps<"fieldset"> & VariantProps<typeof inputGroupAddonVariants>): ReactElement {
  return (
    <fieldset
      data-slot="input-group-addon"
      data-align={align}
      className={cn(inputGroupAddonVariants({ align }), "min-w-0", className)}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("button")) {
          return;
        }

        event.currentTarget.parentElement?.querySelector("input")?.focus();
      }}
      {...props}
    />
  );
}

const inputGroupButtonVariants = cva(
  "flex items-center gap-2 text-sm shadow-none group-data-[size=sm]/input-group:text-[0.8rem]",
  {
    defaultVariants: {
      size: "xs",
    },
    variants: {
      size: {
        "icon-sm":
          "size-8 p-0 group-data-[size=lg]/input-group:size-9 group-data-[size=sm]/input-group:size-7 has-[>svg]:p-0",
        "icon-xs":
          "size-6 rounded-[calc(var(--radius)-3px)] p-0 group-data-[size=lg]/input-group:size-7 has-[>svg]:p-0",
        sm: "",
        // One step taller in a large group, so the button keeps its margin to the border.
        xs: "h-6 gap-1 rounded-[calc(var(--radius)-3px)] px-1.5 group-data-[size=lg]/input-group:h-7 [&>svg:not([class*='size-'])]:size-3.5",
      },
    },
  },
);

function InputGroupButton({
  className,
  type = "button",
  variant = "ghost",
  size = "xs",
  ...props
}: Omit<ComponentProps<typeof Button>, "size" | "type"> &
  VariantProps<typeof inputGroupButtonVariants> & {
    type?: "button" | "submit" | "reset";
  }): ReactElement {
  return (
    <Button
      type={type}
      data-size={size}
      variant={variant}
      className={cn(inputGroupButtonVariants({ size }), className)}
      {...props}
    />
  );
}

function InputGroupText({ className, ...props }: ComponentProps<"span">): ReactElement {
  return (
    <span
      className={cn(
        "flex items-center gap-2 text-sm text-muted-foreground group-data-[size=sm]/input-group:text-[0.8rem] [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

const controlClassName =
  "h-full flex-1 rounded-none md:group-data-[size=sm]/input-group:text-[0.8rem] border-0 bg-transparent shadow-none ring-0 focus-visible:ring-0 disabled:bg-transparent aria-invalid:ring-0 dark:bg-transparent dark:disabled:bg-transparent";

/** For a ui-sdk input that is not our `Input`, such as the control of a PasswordInput. */
const inputGroupInputClassName = cn(inputVariants(), controlClassName);

function InputGroupInput({
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, "size">): ReactElement {
  return <Input className={cn(controlClassName, className)} {...props} />;
}

function InputGroupTextarea({
  className,
  ...props
}: ComponentProps<typeof Textarea>): ReactElement {
  return (
    <Textarea
      className={cn(
        "flex-1 resize-none rounded-none border-0 bg-transparent py-2 md:group-data-[size=sm]/input-group:text-[0.8rem] shadow-none ring-0 focus-visible:ring-0 disabled:bg-transparent aria-invalid:ring-0 dark:bg-transparent dark:disabled:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

export {
  inputGroupInputClassName,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupInput,
  InputGroupTextarea,
};
