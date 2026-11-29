import {
  PasswordInput,
  PasswordInputControl,
  PasswordInputToggle,
} from "@quack/ui/components/password-input";
import { EyeIcon, EyeOffIcon } from "lucide-react";
import type { ComponentProps, ReactElement } from "react";

import { FieldControlError } from "#/field-control-error.tsx";
import { useFieldControl } from "#/use-field-control.ts";

function visibilityIcon(state: { readonly visible: boolean }): ReactElement {
  if (state.visible) return <EyeOffIcon aria-hidden="true" />;

  return <EyeIcon aria-hidden="true" />;
}

/** The toggle keeps its name, "Show password", and says whether the password shows by being pressed. */
export function FormPasswordField({
  autoComplete,
}: Required<Pick<ComponentProps<typeof PasswordInput>, "autoComplete">>): ReactElement {
  const control = useFieldControl();
  const { field, id, size, invalid, describedBy } = control;

  return (
    <>
      <PasswordInput
        size={size}
        name={field.name}
        value={field.state.value}
        onValueChange={field.handleChange}
        autoComplete={autoComplete}
      >
        <PasswordInputControl
          id={id}
          onBlur={field.handleBlur}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
        <PasswordInputToggle aria-label="Show password">{visibilityIcon}</PasswordInputToggle>
      </PasswordInput>
      <FieldControlError control={control} />
    </>
  );
}
