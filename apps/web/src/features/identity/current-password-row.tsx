import { SettingsRowControl, SettingsRowText } from "@quack/ui/components/settings-card";
import type { ComponentType, ReactNode } from "react";

/** The parts of a field of `useAppForm` the row renders. */
export interface PasswordFieldParts {
  readonly Root: ComponentType<{ children: ReactNode }>;
  readonly Label: ComponentType<{ children: ReactNode }>;
  readonly Description: ComponentType<{ children: ReactNode }>;
  readonly Password: ComponentType<{ autoComplete: "current-password" }>;
}

/** The current password a settings section asks for before a change, to make sure whoever holds the Session is the User. */
export function CurrentPasswordRow({ field }: { field: PasswordFieldParts }) {
  return (
    <field.Root>
      <SettingsRowText>
        <field.Label>Current password</field.Label>
        <field.Description>To make sure it is you.</field.Description>
      </SettingsRowText>
      <SettingsRowControl>
        <field.Password autoComplete="current-password" />
      </SettingsRowControl>
    </field.Root>
  );
}
