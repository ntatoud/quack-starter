import type { ReactElement } from "react";
import type { User } from "@quack/contracts/identity/user";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";

import { GuestCard } from "#/features/identity/lib/guest-card.tsx";
import { useSetCurrentUser } from "#/features/identity/lib/current-user.ts";
import { DevQuickSignIn } from "#/features/identity/lib/dev-quick-sign-in.tsx";
import { redirectTarget } from "#/features/identity/lib/redirect-target.ts";
import { SignInForm } from "#/features/identity/lib/sign-in-form.tsx";

export function SignInPage(): ReactElement {
  const setCurrentUser = useSetCurrentUser();
  const navigate = useNavigate();
  const search = useSearch({ from: "/_guest/sign-in" });

  async function onSignedIn(user: User): Promise<void> {
    await setCurrentUser(user);
    await navigate({ href: redirectTarget(search.redirect) });
  }

  return (
    <GuestCard title="Sign in" description="Find your todos where you left them.">
      <SignInForm onSignedIn={onSignedIn} />
      <p className="mt-4 text-sm text-muted-foreground">
        Not signed up yet?{" "}
        <Link to="/sign-up" className="font-medium text-foreground underline underline-offset-4">
          Sign up
        </Link>
      </p>
      {import.meta.env.DEV && <DevQuickSignIn onSignedIn={onSignedIn} />}
    </GuestCard>
  );
}
