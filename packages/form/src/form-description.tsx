import { FieldDescription } from "@quack/ui/components/field";
import { useLayoutEffect } from "react";
import type { ComponentProps } from "react";

import { useRequiredFieldLayout } from "#/form-field.tsx";

export function FormDescription(props: Omit<ComponentProps<typeof FieldDescription>, "id">) {
  const { descriptionId, setHasDescription } = useRequiredFieldLayout("field.Description");

  useLayoutEffect(() => {
    setHasDescription(true);

    return () => setHasDescription(false);
  }, [setHasDescription]);

  return <FieldDescription {...props} id={descriptionId} />;
}
