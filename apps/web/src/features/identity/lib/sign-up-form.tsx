import { EmailAlreadyTaken, TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import { Credentials } from "@quack/contracts/sessions/sessions-api";
import type { User } from "@quack/contracts/identity/user";
import { useMutation } from "@tanstack/react-query";

import { CredentialsForm } from "#/features/identity/lib/credentials-form.tsx";
import { tooManyAttemptsMessage } from "#/features/identity/lib/too-many-attempts-message.ts";
import { browserTimeZone } from "#/features/identity/lib/browser-time-zone.ts";
import { api } from "#/lib/api.ts";

const submitFailure = (cause: unknown) => {
  if (cause instanceof EmailAlreadyTaken) return "A user already signed up with this email.";

  if (cause instanceof TooManyAttempts) return tooManyAttemptsMessage(cause.retryAfter);

  return "Could not sign up. Try again.";
};

export function SignUpForm({ onSignedUp }: { onSignedUp: (user: User) => void | Promise<void> }) {
  const signUp = useMutation(api.sessions.signUp.mutationOptions());

  return (
    <CredentialsForm
      // The time zone is not asked: the browser's is right for most, who change it in the settings otherwise.
      schema={Credentials}
      submit={(credentials) =>
        signUp.mutateAsync({ payload: { ...credentials, timeZone: browserTimeZone() } })
      }
      failureMessage={submitFailure}
      passwordAutoComplete="new-password"
      submitLabel="Sign up"
      onDone={onSignedUp}
    />
  );
}
