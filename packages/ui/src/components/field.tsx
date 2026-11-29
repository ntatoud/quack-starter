import type { ComponentProps, ReactElement, ReactNode } from "react";
import {
  Field as FieldPrimitive,
  FieldDescription as FieldDescriptionPrimitive,
  FieldError as FieldErrorPrimitive,
  FieldGroup as FieldGroupPrimitive,
  FieldLabel as FieldLabelPrimitive,
  FieldLegend as FieldLegendPrimitive,
  FieldSet as FieldSetPrimitive,
} from "@ui-sdk/react/field";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import { cn } from "cn";

import { labelClassName } from "@quack/ui/components/label";
import { Separator } from "@quack/ui/components/separator";

function FieldSet({
  className,
  ...props
}: Omit<ComponentProps<typeof FieldSetPrimitive>, "className"> & {
  className?: string | undefined;
}): ReactElement {
  return (
    <FieldSetPrimitive
      className={cn(
        "flex flex-col gap-4 has-[>[data-slot=checkbox-group]]:gap-3 has-[>[data-slot=radio-group]]:gap-3",
        className,
      )}
      {...props}
    />
  );
}

function FieldLegend({
  className,
  variant = "legend",
  ...props
}: Omit<ComponentProps<typeof FieldLegendPrimitive>, "className"> & {
  className?: string | undefined;
  variant?: "legend" | "label";
}): ReactElement {
  return (
    <FieldLegendPrimitive
      data-variant={variant}
      className={cn(
        "mb-1.5 font-medium data-[variant=label]:text-sm data-[variant=legend]:text-base",
        className,
      )}
      {...props}
    />
  );
}

function FieldGroup({
  className,
  ...props
}: Omit<ComponentProps<typeof FieldGroupPrimitive>, "className"> & {
  className?: string | undefined;
}): ReactElement {
  return (
    <FieldGroupPrimitive
      className={cn(
        "group/field-group @container/field-group flex w-full flex-col gap-5 data-[slot=checkbox-group]:gap-3 *:data-[slot=field-group]:gap-4",
        className,
      )}
      {...props}
    />
  );
}

const fieldVariants = cva("group/field flex w-full gap-2 data-invalid:text-destructive", {
  defaultVariants: {
    orientation: "vertical",
  },
  variants: {
    orientation: {
      horizontal:
        "flex-row items-center has-[>[data-slot=field-content]]:items-start *:data-[slot=field-label]:flex-auto has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
      responsive:
        "flex-col [&>:not([popover],.sr-only)]:w-full @md/field-group:flex-row @md/field-group:items-center @md/field-group:[&>:not([popover])]:w-auto @md/field-group:has-[>[data-slot=field-content]]:items-start @md/field-group:*:data-[slot=field-label]:flex-auto @md/field-group:has-[>[data-slot=field-content]]:[&>[role=checkbox],[role=radio]]:mt-px",
      // A popup (`[popover]`) renders in place, in the Field: stretched, it would be as wide as the window.
      vertical: "flex-col [&>:not([popover],.sr-only)]:w-full",
    },
  },
});

function Field({
  className,
  orientation = "vertical",
  ...props
}: Omit<ComponentProps<typeof FieldPrimitive>, "className"> &
  VariantProps<typeof fieldVariants> & { className?: string | undefined }): ReactElement {
  return (
    <FieldPrimitive
      data-orientation={orientation}
      className={cn(fieldVariants({ orientation }), className)}
      {...props}
    />
  );
}

function FieldContent({ className, ...props }: ComponentProps<"div">): ReactElement {
  return (
    <div
      data-slot="field-content"
      className={cn("group/field-content flex flex-1 flex-col gap-0.5 leading-snug", className)}
      {...props}
    />
  );
}

function FieldLabel({
  className,
  ...props
}: Omit<ComponentProps<typeof FieldLabelPrimitive>, "className"> & {
  className?: string | undefined;
}): ReactElement {
  return (
    <FieldLabelPrimitive
      className={cn(
        labelClassName,
        "group/field-label peer/field-label flex w-fit gap-2 leading-snug group-data-disabled/field:opacity-50 has-data-checked:border-primary/30 has-data-checked:bg-primary/5 has-[>[data-slot=field]]:rounded-lg has-[>[data-slot=field]]:border has-[>[data-slot=field]]:not-has-[:disabled,[data-disabled]]:hover:bg-muted/50 has-[>[data-slot=field]]:has-[:focus-visible]:border-ring has-[>[data-slot=field]]:has-[:focus-visible]:ring-3 has-[>[data-slot=field]]:has-[:focus-visible]:ring-ring/50 *:data-[slot=field]:p-2.5 dark:has-data-checked:border-primary/20 dark:has-data-checked:bg-primary/10",
        "has-[>[data-slot=field]]:w-full has-[>[data-slot=field]]:flex-col",
        className,
      )}
      {...props}
    />
  );
}

function FieldTitle({ className, ...props }: ComponentProps<"div">): ReactElement {
  return (
    <div
      data-slot="field-label"
      className={cn(
        "flex w-fit items-center gap-2 text-sm font-medium group-data-disabled/field:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

function FieldDescription({
  className,
  ...props
}: Omit<ComponentProps<typeof FieldDescriptionPrimitive>, "className"> & {
  className?: string | undefined;
}): ReactElement {
  return (
    <FieldDescriptionPrimitive
      className={cn(
        "text-left text-sm leading-normal font-normal text-muted-foreground group-has-data-horizontal/field:text-balance [[data-variant=legend]+&]:-mt-1.5",
        "last:mt-0 nth-last-2:-mt-1",
        "[&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
        className,
      )}
      {...props}
    />
  );
}

function FieldSeparator({
  children,
  className,
  ...props
}: ComponentProps<"div"> & {
  children?: ReactNode;
}): ReactElement {
  const hasContent = Boolean(children);

  return (
    <div
      data-slot="field-separator"
      data-content={hasContent}
      className={cn(
        "relative -my-2 h-5 text-sm group-data-[variant=outline]/field-group:-mb-2",
        className,
      )}
      {...props}
    >
      <Separator className="absolute inset-0 top-1/2" />
      {hasContent && (
        <span
          className="relative mx-auto block w-fit bg-background px-2 text-muted-foreground"
          data-slot="field-separator-content"
        >
          {children}
        </span>
      )}
    </div>
  );
}

const fieldErrorClassName = "text-sm font-normal text-destructive";

function FieldError({
  className,
  ...props
}: Omit<ComponentProps<typeof FieldErrorPrimitive>, "className"> & {
  className?: string | undefined;
}): ReactElement {
  return <FieldErrorPrimitive className={cn(fieldErrorClassName, className)} {...props} />;
}

export {
  fieldErrorClassName,
  Field,
  FieldLabel,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldContent,
  FieldTitle,
};
