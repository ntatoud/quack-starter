import type { ComponentProps, ReactElement } from "react";
import {
  PasswordInput as PasswordInputPrimitive,
  PasswordInputControl as PasswordInputControlPrimitive,
  PasswordInputToggle as PasswordInputTogglePrimitive,
} from "@ui-sdk/react/password-input";
import { cn } from "cn";

import {
  InputGroup,
  InputGroupButton,
  inputGroupInputClassName,
} from "@quack/ui/components/input-group";

function PasswordInput({
  size = "md",
  ...props
}: Omit<ComponentProps<typeof PasswordInputPrimitive>, "render" | "className"> & {
  size?: ComponentProps<typeof InputGroup>["size"];
}): ReactElement {
  return <PasswordInputPrimitive render={<InputGroup size={size} />} {...props} />;
}

function PasswordInputControl({
  className,
  ...props
}: Omit<ComponentProps<typeof PasswordInputControlPrimitive>, "className"> & {
  className?: string | undefined;
}): ReactElement {
  return (
    <PasswordInputControlPrimitive className={cn(inputGroupInputClassName, className)} {...props} />
  );
}

function PasswordInputToggle({
  className,
  ...props
}: Omit<ComponentProps<typeof PasswordInputTogglePrimitive>, "render" | "className"> & {
  className?: string | undefined;
}): ReactElement {
  return (
    <PasswordInputTogglePrimitive
      render={<InputGroupButton size="icon-xs" className={cn("mr-1", className)} />}
      {...props}
    />
  );
}

export { PasswordInput, PasswordInputControl, PasswordInputToggle };
