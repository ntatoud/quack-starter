import { FieldDescription } from "@quack/ui/components/field";
import { useLayoutEffect } from "react";
import type { ComponentProps } from "react";

import { useRequiredFieldLayout } from "#/form-field.tsx";

export function FormDescription({
  children,
  className,
}: Pick<ComponentProps<typeof FieldDescription>, "children" | "className">) {
  const { descriptionId, setHasDescription } = useRequiredFieldLayout("field.Description");

  useLayoutEffect(() => {
    setHasDescription(true);

    return () => setHasDescription(false);
  }, [setHasDescription]);

  return (
    <FieldDescription id={descriptionId} className={className}>
      {children}
    </FieldDescription>
  );
}
