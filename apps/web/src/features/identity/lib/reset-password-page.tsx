import type { ReactElement } from "react";
import { toast } from "@quack/ui/components/toast";
import { useNavigate, useSearch } from "@tanstack/react-router";

import { ExpiredResetLink } from "#/features/identity/lib/expired-reset-link.tsx";
import { GuestCard } from "#/features/identity/lib/guest-card.tsx";
import { ResetPasswordForm } from "#/features/identity/lib/reset-password-form.tsx";

export function ResetPasswordPage(): ReactElement {
  const navigate = useNavigate();
  const { token } = useSearch({ from: "/_guest/reset-password" });
  const expired = token === undefined;

  return (
    <GuestCard
      title="Choose a new password"
      description="It replaces the old one, and signs you out on every device."
    >
      {expired && <ExpiredResetLink />}
      {!expired && (
        <ResetPasswordForm
          token={token}
          onReset={async () => {
            await navigate({ to: "/sign-in" });
            toast.success("Password changed", { description: "Sign in with your new password." });
          }}
        />
      )}
    </GuestCard>
  );
}
