import { FieldLabel } from "@quack/ui/components/field";
import { cn } from "cn";
import type { ComponentProps, ReactElement } from "react";

import { useRequiredFieldLayout } from "#/form-field.tsx";
import { textSize } from "#/size.ts";

export function FormLabel({
  className,
  children,
}: Pick<ComponentProps<typeof FieldLabel>, "children" | "className">): ReactElement {
  const layout = useRequiredFieldLayout("field.Label");

  return (
    // oxlint-disable-next-line shadcn/require-static-classes -- the linter reads no import; textSize is a map of static classes
    <FieldLabel htmlFor={layout.id} className={cn(textSize[layout.size], className)}>
      {children}
    </FieldLabel>
  );
}
