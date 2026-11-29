import type { ReactElement } from "react";
import {
  EmailAlreadyTaken,
  TooManyAttempts,
  WrongPassword,
} from "@quack/contracts/identity/identity-errors";
import { EmailChangeRequestPayload } from "@quack/contracts/email-change/email-change-api";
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
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Schema } from "effect";

import { CurrentPasswordRow, tooManyAttemptsMessage } from "#/features/identity/index.ts";
import { api } from "#/lib/api.ts";

const decodePayload = Schema.decodeSync(EmailChangeRequestPayload);

// A refusal of one field shows on it; the others are about the form as a whole.
function failure(cause: unknown): FieldRefusedError | SubmitFailedError {
  if (Schema.is(WrongPassword)(cause))
    return new FieldRefusedError("password", "This is not your current password.", { cause });

  if (Schema.is(EmailAlreadyTaken)(cause))
    return new FieldRefusedError("newEmail", "This email cannot be yours: an account has it.", {
      cause,
    });

  if (Schema.is(TooManyAttempts)(cause))
    return new SubmitFailedError(tooManyAttemptsMessage(cause.retryAfter), { cause });

  return new SubmitFailedError("Could not send the link. Try again.", { cause });
}

/** Asks for an Email Change: the new email takes effect once the link mailed to it is opened. */
export function EmailChangeForm({
  currentEmail,
}: Readonly<{ currentEmail: string }>): ReactElement {
  const queryClient = useQueryClient();
  const requestEmailChange = useMutation(api.emailChange.requestEmailChange.mutationOptions());

  const form = useAppForm({
    ...schemaFormOptions(EmailChangeRequestPayload, { newEmail: "", password: "" }),
    onSubmit: async ({ value, formApi }) => {
      try {
        await requestEmailChange.mutateAsync({ payload: decodePayload(value) });
      } catch (error) {
        throw failure(error);
      }

      formApi.reset();
      await queryClient.invalidateQueries({ queryKey: api.sessions.me.key() });
    },
  });

  return (
    <form.AppForm>
      <form.Root className="flex flex-col gap-3">
        <SettingsCard>
          <div data-slot="field">
            <SettingsRowText>
              <p className="text-sm font-medium">Current email</p>
              <p className="text-sm text-muted-foreground">The one you sign in with.</p>
            </SettingsRowText>
            <SettingsRowControl>
              <p className="truncate text-sm">{currentEmail}</p>
            </SettingsRowControl>
          </div>
          <form.AppField name="newEmail">
            {(field) => (
              <field.Root>
                <SettingsRowText>
                  <field.Label>New email</field.Label>
                  <field.Description>
                    We send it a link: your email changes once you open it.
                  </field.Description>
                </SettingsRowText>
                <SettingsRowControl>
                  <field.Text type="email" autoComplete="email" />
                </SettingsRowControl>
              </field.Root>
            )}
          </form.AppField>
          <form.AppField name="password">
            {(field) => <CurrentPasswordRow field={field} />}
          </form.AppField>
          <SettingsCardFooter>
            <form.SubmitButton>Send the link</form.SubmitButton>
          </SettingsCardFooter>
        </SettingsCard>
      </form.Root>
    </form.AppForm>
  );
}
