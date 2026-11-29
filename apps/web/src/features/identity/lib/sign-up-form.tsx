import type { ReactElement } from "react";
import { EmailAlreadyTaken, TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import { Credentials } from "@quack/contracts/sessions/sessions-api";
import type { User } from "@quack/contracts/identity/user";
import { useMutation } from "@tanstack/react-query";
import { Schema } from "effect";

import { CredentialsForm } from "#/features/identity/lib/credentials-form.tsx";
import { tooManyAttemptsMessage } from "#/features/identity/lib/too-many-attempts-message.ts";
import { browserTimeZone } from "#/features/identity/lib/browser-time-zone.ts";
import { api } from "#/lib/api.ts";

function submitFailure(cause: unknown): string {
  if (Schema.is(EmailAlreadyTaken)(cause)) return "A user already signed up with this email.";

  if (Schema.is(TooManyAttempts)(cause)) return tooManyAttemptsMessage(cause.retryAfter);

  return "Could not sign up. Try again.";
}

export function SignUpForm({
  onSignedUp,
}: Readonly<{
  onSignedUp: (user: User) => void | Promise<void>;
}>): ReactElement {
  const signUp = useMutation(api.sessions.signUp.mutationOptions());

  return (
    <CredentialsForm
      // The time zone is not asked: the browser's is right for most, who change it in the settings otherwise.
      schema={Credentials}
      submit={async (credentials) =>
        await signUp.mutateAsync({
          payload: { ...credentials, timeZone: browserTimeZone() },
        })
      }
      failureMessage={submitFailure}
      passwordAutoComplete="new-password"
      submitLabel="Sign up"
      onDone={onSignedUp}
    />
  );
}
