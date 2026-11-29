import type { ReactElement } from "react";
import { EmailAlreadyTaken, ExpiredLink } from "@quack/contracts/identity/identity-errors";
import { Button } from "@quack/ui/components/button";
import { useMutation } from "@tanstack/react-query";
import { Schema } from "effect";

import { ExpiredEmailLink } from "#/features/email-change/lib/expired-email-link.tsx";
import { api } from "#/lib/api.ts";

function failureMessage(emailTaken: boolean): string {
  if (emailTaken) {
    return "Another account has taken this email since you asked for it. Your email has not changed.";
  }

  return "Could not confirm the email. Try again.";
}

/** Confirms an Email Change, signed in or not: the token is the proof. */
export function ConfirmEmail({
  token,
  onConfirmed,
}: Readonly<{
  token: string;
  onConfirmed: () => void | Promise<void>;
}>): ReactElement {
  const confirmEmailChange = useMutation({
    ...api.emailChange.confirmEmailChange.mutationOptions(),
    onSuccess: async () => {
      await onConfirmed();
    },
  });

  if (Schema.is(ExpiredLink)(confirmEmailChange.error)) return <ExpiredEmailLink />;

  return (
    <div className="flex flex-col gap-4">
      {confirmEmailChange.error !== null && (
        <p role="alert" className="text-sm text-destructive">
          {failureMessage(Schema.is(EmailAlreadyTaken)(confirmEmailChange.error))}
        </p>
      )}
      <Button
        disabled={confirmEmailChange.isPending || confirmEmailChange.isSuccess}
        onClick={() => {
          confirmEmailChange.mutate({ payload: { token } });
        }}
      >
        Confirm this email
      </Button>
    </div>
  );
}
