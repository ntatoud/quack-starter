import { useMutation } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { useSetCurrentUser } from "#/features/identity/lib/current-user.ts";
import { api } from "#/lib/api.ts";
import type { ApiMutationResult } from "#/lib/api.ts";

export function useSignOut(): ApiMutationResult<
  ReturnType<typeof api.sessions.signOut.mutationOptions>
> {
  const setCurrentUser = useSetCurrentUser();
  const navigate = useNavigate();

  return useMutation(
    api.sessions.signOut.mutationOptions({
      onSuccess: async () => {
        await setCurrentUser(null);
        await navigate({ to: "/sign-in" });
      },
    }),
  );
}

export function signOutLabel({ isPending }: Readonly<{ isPending: boolean }>): string {
  if (isPending) return "Signing out…";

  return "Sign out";
}

export const signOutFailed = "Could not sign out. Try again.";
