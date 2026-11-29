import type { ReactElement } from "react";
import { TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import { PasswordResetRequestPayload } from "@quack/contracts/password-reset/password-reset-api";
import type { Email } from "@quack/contracts/identity/user";
import { schemaFormOptions } from "@quack/form/schema-form-options";
import { SubmitFailedError } from "@quack/form/submit-failed";
import { useAppForm } from "@quack/form/use-app-form";
import { useMutation } from "@tanstack/react-query";
import { Schema } from "effect";
import { useState } from "react";

import { tooManyAttemptsMessage } from "#/features/identity/lib/too-many-attempts-message.ts";
import { api } from "#/lib/api.ts";

function failureMessage(cause: unknown): string {
  if (Schema.is(TooManyAttempts)(cause)) return tooManyAttemptsMessage(cause.retryAfter);

  return "Could not send the link. Try again.";
}

/** What it says once sent is the same whether a User has the email or not. */
export function PasswordResetRequestForm(): ReactElement {
  const requestPasswordReset = useMutation(
    api.passwordReset.requestPasswordReset.mutationOptions(),
  );

  const [sentTo, setSentTo] = useState<Email | null>(null);

  const form = useAppForm({
    ...schemaFormOptions(PasswordResetRequestPayload, { email: "" }),
    onSubmit: async ({ value }) => {
      const payload = Schema.decodeSync(PasswordResetRequestPayload)(value);

      try {
        await requestPasswordReset.mutateAsync({ payload });
      } catch (error) {
        throw new SubmitFailedError(failureMessage(error), { cause: error });
      }

      setSentTo(payload.email);
    },
  });

  if (sentTo !== null) {
    return (
      <output className="block text-sm">
        If an account exists for {sentTo}, we sent it a link to choose a new password.
      </output>
    );
  }

  return (
    <form.AppForm>
      <form.Root className="flex flex-col gap-4">
        <form.AppField name="email">
          {(field) => (
            <field.Root>
              <field.Label>Email</field.Label>
              <field.Text type="email" autoComplete="email" />
              <field.Description>The one you sign in with.</field.Description>
            </field.Root>
          )}
        </form.AppField>
        <form.SubmitButton>Send the link</form.SubmitButton>
      </form.Root>
    </form.AppForm>
  );
}
