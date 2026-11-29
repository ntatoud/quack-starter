import { User } from "@quack/contracts/identity/user";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { appendResponseHeader, getRequestHeader, getRequestIP } from "@tanstack/react-start/server";
import { Schema } from "effect";

import { fetchCurrentUser } from "#/features/identity/lib/fetch-current-user.server.ts";
import { serverEnv } from "#/env/server.ts";

const encodeUser = Schema.encodeSync(User);

function encodedOrNull(user: User | null): typeof User.Encoded | null {
  if (user === null) return null;

  return encodeUser(user);
}

const getCurrentUser = createServerFn({ method: "GET" }).handler(async () => {
  const { user, setCookie } = await fetchCurrentUser({
    apiUrl: serverEnv.API_URL,
    clientIp: getRequestIP(),
    cookie: getRequestHeader("cookie"),
  });

  // Appended, not set: setting the header would replace the cookies already on the response.
  if (setCookie.length > 0) appendResponseHeader("set-cookie", setCookie);

  return encodedOrNull(user);
});

export const currentUserQueryOptions = queryOptions({
  queryFn: async () => await getCurrentUser(),
  queryKey: ["me"],
});

/** Drops the queries of the User before. */
export function setCurrentUserData(
  queryClient: QueryClient,
  user: typeof User.Encoded | null,
): void {
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] !== currentUserQueryOptions.queryKey[0],
  });
  queryClient.setQueryData(currentUserQueryOptions.queryKey, user);
}

export function useSetCurrentUser(): (user: User | null) => Promise<void> {
  const queryClient = useQueryClient();
  const router = useRouter();

  return async (user: User | null) => {
    setCurrentUserData(queryClient, encodedOrNull(user));
    await router.invalidate();
  };
}

/** After a change to the Current User's own data: the other queries stay, since they belong to the same User. */
export function useUpdateCurrentUser(): (user: User) => Promise<void> {
  const queryClient = useQueryClient();
  const router = useRouter();

  return async (user: User) => {
    queryClient.setQueryData(currentUserQueryOptions.queryKey, encodeUser(user));
    await router.invalidate();
  };
}
