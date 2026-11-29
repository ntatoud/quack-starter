import { FieldDescription } from "@quack/ui/components/field";
import { useLayoutEffect } from "react";
import type { ComponentProps, ReactElement } from "react";

import { useRequiredFieldLayout } from "#/form-field.tsx";

export function FormDescription({
  children,
  className,
}: Pick<ComponentProps<typeof FieldDescription>, "children" | "className">): ReactElement {
  const { descriptionId, setHasDescription } = useRequiredFieldLayout("field.Description");

  useLayoutEffect(() => {
    setHasDescription(true);

    return (): void => {
      setHasDescription(false);
    };
  }, [setHasDescription]);

  return (
    <FieldDescription id={descriptionId} className={className}>
      {children}
    </FieldDescription>
  );
}
