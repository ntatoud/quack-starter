import { Button } from "@quack/ui/components/button";
import { cn } from "cn";
import { useSelector } from "@tanstack/react-form";
import type { ComponentProps, ReactElement } from "react";

import { useFormContext } from "#/context.ts";
import type { Size } from "#/size.ts";

const buttonSize = { lg: "lg", md: "default", sm: "sm" } as const satisfies Record<Size, string>;

/** Stays enabled while the form is invalid: a disabled button is skipped by the keyboard and explains nothing. */
export function FormSubmitButton({
  size = "md",
  className,
  children,
  form: formId,
}: { size?: Size } & Pick<
  ComponentProps<typeof Button>,
  "children" | "className" | "form"
>): ReactElement {
  const form = useFormContext();
  const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);

  return (
    <Button
      form={formId}
      // The button's own disabled style needs the `disabled` attribute, which would drop the focus.
      className={cn("aria-disabled:pointer-events-none aria-disabled:opacity-50", className)}
      type="submit"
      size={buttonSize[size]}
      disabled={isSubmitting}
      focusableWhenDisabled
    >
      {children}
    </Button>
  );
}
