import type { ReactElement } from "react";
import { SettingsRowControl, SettingsRowText } from "@quack/ui/components/settings-card";
import type { FieldComponents } from "@quack/form/use-app-form";

/** The current password a settings section asks for before a change, to make sure whoever holds the Session is the User. */
export function CurrentPasswordRow({ field }: Readonly<{ field: FieldComponents }>): ReactElement {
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
