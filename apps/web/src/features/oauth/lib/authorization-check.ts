import { AuthorizationRequestParams } from "@quack/contracts/oauth/authorization-request";
import type { QueryClient } from "@tanstack/react-query";
import { Option, Struct } from "effect";

import { api } from "#/lib/api.ts";

const paramNames = Struct.keys(AuthorizationRequestParams.fields);

export function authorizationParamsOf(searchStr: string): AuthorizationRequestParams {
  const search = new URLSearchParams(searchStr);

  return Object.fromEntries(
    paramNames.flatMap((name) => {
      const value = search.get(name);

      if (value === null) return [];

      return [[name, value]];
    }),
  );
}

export function authorizationCheckOptions(
  params: AuthorizationRequestParams,
): ReturnType<typeof api.oauth.checkAuthorization.queryOptions> {
  return api.oauth.checkAuthorization.queryOptions({
    input: { payload: params },
    refetchOnWindowFocus: false,
    // A refused request is refused again; the CSRF token lasts as long as the Session.
    retry: false,
    staleTime: Infinity,
  });
}

/**
 * Where to send the User when Quack remembers their consent: the request is approved before the page
 * shows. None when the page must ask, which is also what a failed check or approval leads to,
 * so the page shows the failure or asks.
 */
export async function rememberedConsentRedirect(
  queryClient: QueryClient,
  params: AuthorizationRequestParams,
): Promise<Option.Option<string>> {
  try {
    const request = await queryClient.query({
      ...authorizationCheckOptions(params),
      staleTime: "static",
    });

    if (!request.consentRemembered) return Option.none();

    // Through the client's cache, as `useMutation` would: its handlers see the call.
    const { redirectTo } = await queryClient
      .getMutationCache()
      .build(queryClient, api.oauth.approveAuthorization.mutationOptions())
      // What the Grant holds, not only what is asked: approving sets the Grant to exactly what is approved.
      .execute({
        payload: {
          ...params,
          csrfToken: request.csrfToken,
          permissions: request.grantedPermissions ?? request.permissions,
        },
      });

    return Option.some(redirectTo);
  } catch {
    return Option.none();
  }
}
