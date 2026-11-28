import { TooManyAttempts, WrongPassword } from "@quack/contracts/identity/identity-errors";
import { PasswordChangePayload } from "@quack/contracts/identity/identity-api";
import { FieldRefused } from "@quack/form/field-refused";
import { schemaFormOptions } from "@quack/form/schema-form-options";
import { SubmitFailed } from "@quack/form/submit-failed";
import { useAppForm } from "@quack/form/use-app-form";
import {
  SettingsCard,
  SettingsCardFooter,
  SettingsRowControl,
  SettingsRowText,
} from "@quack/ui/components/settings-card";
import { toast } from "@quack/ui/components/toast";
import { useMutation } from "@tanstack/react-query";
import { Schema } from "effect";

import { CurrentPasswordRow } from "#/features/identity/current-password-row.tsx";
import { tooManyAttemptsMessage } from "#/features/identity/too-many-attempts-message.ts";
import { api } from "#/lib/api.ts";

const decodePayload = Schema.decodeSync(PasswordChangePayload);

const failure = (cause: unknown) => {
  if (cause instanceof WrongPassword)
    return new FieldRefused("currentPassword", "This is not your current password.", { cause });

  return new SubmitFailed(
    cause instanceof TooManyAttempts
      ? tooManyAttemptsMessage(cause.retryAfter)
      : "Could not change the password. Try again.",
    { cause },
  );
};

/** Makes a Password Change: the other devices signed in are signed out, this one stays. */
export function PasswordChangeForm() {
  const changePassword = useMutation(api.identity.changePassword.mutationOptions());

  const form = useAppForm({
    ...schemaFormOptions(PasswordChangePayload, { currentPassword: "", newPassword: "" }),
    onSubmit: async ({ value, formApi }) => {
      await changePassword
        .mutateAsync({ payload: decodePayload(value) })
        .catch((cause: unknown) => {
          throw failure(cause);
        });

      formApi.reset();
      toast.success("Password changed", { description: "Your other devices are signed out." });
    },
  });

  return (
    <form.AppForm>
      <form.Root className="flex flex-col gap-3">
        <SettingsCard>
          <form.AppField name="currentPassword">
            {(field) => <CurrentPasswordRow field={field} />}
          </form.AppField>
          <form.AppField name="newPassword">
            {(field) => (
              <field.Root>
                <SettingsRowText>
                  <field.Label>New password</field.Label>
                  <field.Description>
                    Your other devices are signed out: sign in there with it.
                  </field.Description>
                </SettingsRowText>
                <SettingsRowControl>
                  <field.Password autoComplete="new-password" />
                </SettingsRowControl>
              </field.Root>
            )}
          </form.AppField>
          <SettingsCardFooter>
            <form.SubmitButton>Change the password</form.SubmitButton>
          </SettingsCardFooter>
        </SettingsCard>
      </form.Root>
    </form.AppForm>
  );
}
