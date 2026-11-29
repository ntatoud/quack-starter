import type { UserId } from "@quack/contracts/identity/user";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";

import { userQueryOptions } from "#/features/users/lib/users-query.ts";
import { api } from "#/lib/api.ts";
import type { ApiMutationResult } from "#/lib/api.ts";

/** Deletes the User, then leads to the Users table. A User another Admin deleted first counts as deleted. */
export function useDeleteUser(
  id: UserId,
): ApiMutationResult<ReturnType<typeof api.users.remove.mutationOptions>> {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function leave(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: api.users.list.key() });
    // The page goes before the User's query: still shown, it would ask again for them, and be told they are not found.
    await navigate({ to: "/admin/users" }).finally(() => {
      queryClient.removeQueries({ queryKey: userQueryOptions(id).queryKey });
    });
  }

  return useMutation(
    api.users.remove.mutationOptions({
      onError: async (error) => {
        if (error._tag === "UserNotFound") await leave();
      },
      onSuccess: leave,
    }),
  );
}
