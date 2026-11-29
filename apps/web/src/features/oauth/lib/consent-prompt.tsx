import type { ReactElement } from "react";
import type { User } from "@quack/contracts/identity/user";
import type {
  AuthorizationRequest,
  AuthorizationRequestParams,
} from "@quack/contracts/oauth/authorization-request";
import type { Permission } from "@quack/contracts/permission";
import { Button } from "@quack/ui/components/button";
import { Checkbox } from "@quack/ui/components/checkbox";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@quack/ui/components/empty";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@quack/ui/components/field";
import { Skeleton } from "@quack/ui/components/skeleton";
import { matchQuery } from "@quack/ui-state/ui-state";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { ChevronDownIcon, TriangleAlertIcon } from "lucide-react";

import { tooManyAttemptsMessage } from "#/features/identity/index.ts";
import { authorizationCheckOptions } from "#/features/oauth/lib/authorization-check.ts";
import { consentMachine } from "#/features/oauth/lib/consent-machine.ts";
import { consentAsk, consentSentence } from "#/features/oauth/lib/consent-sentence.ts";
import { userLabel } from "#/features/users/index.ts";
import { api } from "#/lib/api.ts";
import { useFsm } from "#/lib/use-fsm.ts";

// Stable, so React calls it once, as the sentence mounts: read first by a screen reader, and the place Tab
// starts from, Approve coming next.
function focusOnMount(element: HTMLElement | null): void {
  element?.focus();
}

function grantedLabel(granted: boolean): string {
  if (granted) return "Already given";

  return "New";
}

function ConsentQuestion({
  request,
  params,
  currentUser,
  onRedirect,
  onSwitchAccount,
}: ConsentPromptProps & { readonly request: AuthorizationRequest }): ReactElement {
  const { aiClient, grantedPermissions } = request;

  // Unticking what the Grant holds takes it away, so it starts ticked as what the AI Client asks for.
  const machine = useMemo(
    () =>
      consentMachine(new Set<Permission>([...request.permissions, ...(grantedPermissions ?? [])])),
    [request.permissions, grantedPermissions],
  );

  const [state, send, can] = useFsm(machine);
  const { ticked } = state.context;

  const decision = { payload: { ...params, csrfToken: request.csrfToken } };

  const approval = {
    payload: {
      ...decision.payload,
      permissions: request.grantablePermissions.filter((permission) => ticked.has(permission)),
    },
  };

  function onSuccess({ redirectTo }: { readonly redirectTo: string }): void {
    onRedirect(redirectTo);
  }

  const approve = useMutation(api.oauth.approveAuthorization.mutationOptions({ onSuccess }));
  const deny = useMutation(api.oauth.denyAuthorization.mutationOptions({ onSuccess }));
  const ask = consentAsk(request);

  const settled = {
    onError: (): void => {
      send({ type: "failed" });
    },
    onSuccess: (): void => {
      send({ type: "succeeded" });
    },
  };

  if (state.value === "leaving") {
    return (
      <output className="block text-center text-sm text-muted-foreground">
        Going back to {aiClient.name}…
      </output>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <h1
        ref={focusOnMount}
        tabIndex={-1}
        className="text-center text-xl font-semibold tracking-tight outline-none"
      >
        {consentSentence(aiClient, request.permissions, ask)}
      </h1>
      {request.loopbackOnly && (
        <div
          role="note"
          className="flex gap-3 rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm"
        >
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
          <p>
            <span className="font-medium">Runs on this machine.</span>{" "}
            <span className="text-muted-foreground">
              Any program on it could claim to be {aiClient.name}. Approve only if you started it
              yourself.
            </span>
          </p>
        </div>
      )}
      <FieldSet className="gap-3">
        <FieldLegend variant="label">Permissions</FieldLegend>
        {request.grantablePermissions.map((permission) => (
          <Field key={permission} orientation="horizontal">
            <Checkbox
              checked={ticked.has(permission)}
              disabled={!can({ on: !ticked.has(permission), permission, type: "toggle" })}
              onCheckedChange={(checked) => {
                send({ on: checked === true, permission, type: "toggle" });
              }}
            />
            <FieldContent>
              <FieldLabel>
                <code>{permission}</code>
              </FieldLabel>
              {grantedPermissions !== null && (
                <FieldDescription className="text-xs">
                  {grantedLabel(grantedPermissions.includes(permission))}
                </FieldDescription>
              )}
            </FieldContent>
          </Field>
        ))}
      </FieldSet>
      <div className="flex flex-col gap-2">
        <Button
          size="lg"
          className="h-12 w-full text-base"
          disabled={!can({ type: "approve" })}
          onClick={() => {
            if (send({ type: "approve" })) approve.mutate(approval, settled);
          }}
        >
          Approve
        </Button>
        <Button
          variant="ghost"
          disabled={!can({ type: "deny" })}
          onClick={() => {
            if (send({ type: "deny" })) deny.mutate(decision, settled);
          }}
        >
          Deny
        </Button>
        {state.value === "failed" && (
          <p role="alert" className="text-center text-sm text-destructive">
            Could not send your answer. Try again.
          </p>
        )}
      </div>
      <details className="group rounded-lg border text-sm">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 font-medium">
          Details
          <ChevronDownIcon aria-hidden className="size-4 group-open:rotate-180" />
        </summary>
        <div className="flex flex-col gap-3 border-t px-4 py-3">
          <p>
            You go back to <strong>{request.redirectHost}</strong> afterwards.
          </p>
          <p className="text-muted-foreground">
            The name “{aiClient.name}” is what the AI Client says it is. Only {aiClient.host} is
            verified.
          </p>
        </div>
      </details>
      <p className="text-center text-sm text-muted-foreground">
        Signed in as <span className="font-medium text-foreground">{userLabel(currentUser)}</span>.{" "}
        <Button variant="link" size="xs" className="h-auto p-0" onClick={onSwitchAccount}>
          Not you? Switch account
        </Button>
      </p>
    </div>
  );
}

export interface ConsentPromptProps {
  readonly params: AuthorizationRequestParams;
  readonly currentUser: typeof User.Encoded;
  readonly onRedirect: (url: string) => void;
  readonly onSwitchAccount: () => void;
}

/** Asks the Current User whether an AI Client may act for them, once Quack has checked its request. */
export function ConsentPrompt({
  params,
  currentUser,
  onRedirect,
  onSwitchAccount,
}: ConsentPromptProps): ReactElement {
  const check = useQuery(authorizationCheckOptions(params));

  return matchQuery(check, {
    Error: ({ error }) => {
      if (error._tag === "AuthorizationRequestRefused") {
        return (
          <div role="alert" className="flex flex-col gap-2 text-center">
            <h1 className="text-xl font-semibold tracking-tight">
              This request cannot be approved
            </h1>
            <p className="text-sm text-muted-foreground">{error.error_description}</p>
          </div>
        );
      }

      return (
        <Empty>
          <EmptyHeader role="alert">
            <EmptyTitle>
              <h1>Could not load the request</h1>
            </EmptyTitle>
            <EmptyDescription>
              {error._tag === "TooManyAttempts" && tooManyAttemptsMessage(error.retryAfter)}
              {error._tag !== "TooManyAttempts" && "Check your connection and try again."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              size="sm"
              disabled={check.isFetching}
              onClick={async () => {
                await check.refetch();
              }}
            >
              Try again
            </Button>
          </EmptyContent>
        </Empty>
      );
    },
    Pending: () => (
      <div className="flex flex-col gap-4">
        <output className="sr-only">Checking the request…</output>
        <Skeleton aria-hidden className="h-9 w-full" />
        <Skeleton aria-hidden className="h-12 w-full" />
      </div>
    ),
    Success: ({ data }) => (
      <ConsentQuestion
        request={data}
        params={params}
        currentUser={currentUser}
        onRedirect={onRedirect}
        onSwitchAccount={onSwitchAccount}
      />
    ),
  });
}
