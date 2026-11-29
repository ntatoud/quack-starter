import type { ReactElement } from "react";
import { TooManyAttempts, WrongPassword } from "@quack/contracts/identity/identity-errors";
import { PasswordChangePayload } from "@quack/contracts/identity/identity-api";
import { FieldRefusedError } from "@quack/form/field-refused";
import { schemaFormOptions } from "@quack/form/schema-form-options";
import { SubmitFailedError } from "@quack/form/submit-failed";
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

import { CurrentPasswordRow, tooManyAttemptsMessage } from "#/features/identity/index.ts";
import { api } from "#/lib/api.ts";

const decodePayload = Schema.decodeSync(PasswordChangePayload);

function failure(cause: unknown): FieldRefusedError | SubmitFailedError {
  if (Schema.is(WrongPassword)(cause))
    return new FieldRefusedError("currentPassword", "This is not your current password.", {
      cause,
    });

  if (Schema.is(TooManyAttempts)(cause))
    return new SubmitFailedError(tooManyAttemptsMessage(cause.retryAfter), { cause });

  return new SubmitFailedError("Could not change the password. Try again.", { cause });
}

/** Makes a Password Change: the other devices signed in are signed out, this one stays. */
export function PasswordChangeForm(): ReactElement {
  const changePassword = useMutation(api.identity.changePassword.mutationOptions());

  const form = useAppForm({
    ...schemaFormOptions(PasswordChangePayload, { currentPassword: "", newPassword: "" }),
    onSubmit: async ({ value, formApi }) => {
      try {
        await changePassword.mutateAsync({ payload: decodePayload(value) });
      } catch (error) {
        throw failure(error);
      }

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
