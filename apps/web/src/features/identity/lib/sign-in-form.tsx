import type { ReactElement } from "react";
import { InvalidCredentials, TooManyAttempts } from "@quack/contracts/identity/identity-errors";
import { SignInPayload } from "@quack/contracts/sessions/sessions-api";
import type { User } from "@quack/contracts/identity/user";
import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Schema } from "effect";

import { CredentialsForm } from "#/features/identity/lib/credentials-form.tsx";
import { tooManyAttemptsMessage } from "#/features/identity/lib/too-many-attempts-message.ts";
import { api } from "#/lib/api.ts";

function submitFailure(cause: unknown): string {
  if (Schema.is(InvalidCredentials)(cause)) return "Wrong email or password.";

  if (Schema.is(TooManyAttempts)(cause)) return tooManyAttemptsMessage(cause.retryAfter);

  return "Could not sign in. Try again.";
}

export function SignInForm({
  onSignedIn,
}: Readonly<{
  onSignedIn: (user: User) => void | Promise<void>;
}>): ReactElement {
  const signIn = useMutation(api.sessions.signIn.mutationOptions());

  return (
    <CredentialsForm
      schema={SignInPayload}
      submit={async (payload) => await signIn.mutateAsync({ payload })}
      failureMessage={submitFailure}
      passwordAutoComplete="current-password"
      submitLabel="Sign in"
      passwordAction={
        <Link
          to="/forgot-password"
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Forgot password?
        </Link>
      }
      onDone={onSignedIn}
    />
  );
}
