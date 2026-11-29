import type { User, UserId } from "@quack/contracts/identity/user";
import type { UserChanges } from "@quack/contracts/users/users-api";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@quack/ui/components/alert-dialog";
import { Button } from "@quack/ui/components/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@quack/ui/components/empty";
import { Skeleton } from "@quack/ui/components/skeleton";
import { matchQuery } from "@quack/ui-state/ui-state";
import { useMutation, useQuery } from "@tanstack/react-query";
import type { ReactNode, ReactElement } from "react";

import { ButtonLink } from "#/components/button-link.tsx";
import { useDeleteUser } from "#/features/users/lib/use-delete-user.ts";
import { userActionsMachine } from "#/features/users/lib/user-actions-machine.ts";
import type { Confirmed } from "#/features/users/lib/user-actions-machine.ts";
import { userQueryOptions } from "#/features/users/lib/users-query.ts";
import {
  CountryCell,
  DateCell,
  OnboardedCell,
  RoleBadge,
  StatusBadge,
  TimeAgoCell,
} from "#/features/users/lib/users-cells.tsx";
import { labelOf } from "#/features/users/lib/users-filters.ts";
import { userLabel } from "#/features/users/lib/full-name.ts";
import { UserAvatar } from "#/features/users/lib/user-avatar.tsx";
import { api } from "#/lib/api.ts";
import { invalidating } from "#/lib/invalidate-queries.ts";
import { useFsm } from "#/lib/use-fsm.ts";

const invalidateUsers = invalidating(api.users.key());

const changeFailed = "Could not change the user. Try again.";

function Failure({ message }: Readonly<{ message: string | undefined }>): ReactElement {
  return (
    <p role="alert" className="text-sm text-destructive empty:hidden">
      {message ?? ""}
    </p>
  );
}

/** What the dialog reads from the actions of its user: whether it shows, whether a request runs, how it ended. */
interface ConfirmDialog {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly busy: boolean;
  readonly failure: string | undefined;
  readonly onConfirm: () => void;
}

/** Asks before `onConfirm`, and stays open until it succeeds: a failure is said in the dialog, which can be retried. */
function ConfirmButton({
  label,
  title,
  description,
  confirmLabel = label,
  destructive = false,
  dialog: { open, onOpenChange, busy, failure, onConfirm },
}: Readonly<{
  label: string;
  title: string;
  description: string;
  /** Not part of the trigger's label for a `destructive` one: an agent pressing it must not match the trigger. */
  confirmLabel?: string;
  destructive?: boolean;
  dialog: ConfirmDialog;
}>): ReactElement {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogTrigger
        render={
          <Button variant={destructive ? "destructive" : "outline"} size="sm" disabled={busy} />
        }
      >
        {label}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <Failure message={failure} />
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={onConfirm}
            data-agent-confirm={destructive ? `${title} ${description}` : undefined}
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function UserActions({ user }: Readonly<{ user: User }>): ReactElement {
  const [state, send] = useFsm(userActionsMachine);
  const change = useMutation(api.users.update.mutationOptions(invalidateUsers));
  const remove = useDeleteUser(user.id);
  const busy = state.value === "changing" || state.value === "confirming";

  const settled = {
    onError: (): void => {
      send({ type: "failed" });
    },
    onSuccess: (): void => {
      send({ type: "succeeded" });
    },
  };

  function applyNow(payload: UserChanges): void {
    if (send({ type: "apply" })) change.mutate({ params: { id: user.id }, payload }, settled);
  }

  const asked = state.context.which ?? null;

  function confirmed(which: Confirmed, failure: string, run: () => void): ConfirmDialog {
    return {
      busy,
      failure: state.value === "confirmFailed" ? failure : undefined,
      onConfirm: () => {
        if (send({ type: "confirm" })) run();
      },
      onOpenChange: (open) => {
        if (open) send({ type: "ask", which });
        else send({ type: "dismiss" });
      },
      open: asked === which,
    };
  }

  function confirmedChange(payload: UserChanges): () => void {
    return () => {
      change.mutate({ params: { id: user.id }, payload }, settled);
    };
  }

  const name = userLabel(user);

  return (
    <div className="flex flex-col gap-2 sm:items-end">
      <div className="flex flex-wrap gap-2">
        {user.role === "admin" && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              applyNow({ role: "user" });
            }}
          >
            Remove admin
          </Button>
        )}
        {user.role === "user" && (
          <ConfirmButton
            label="Make admin"
            title={`Make ${name} an admin?`}
            description="They will see every user, and can suspend them or change their role."
            dialog={confirmed("promote", changeFailed, confirmedChange({ role: "admin" }))}
          />
        )}
        {user.status === "active" && (
          <ConfirmButton
            label="Suspend"
            title={`Suspend ${name}?`}
            description="They are signed out at their next request, and cannot sign in until they are reactivated."
            confirmLabel="Suspend user"
            destructive
            dialog={confirmed("suspend", changeFailed, confirmedChange({ status: "suspended" }))}
          />
        )}
        {user.status === "suspended" && (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => {
              applyNow({ status: "active" });
            }}
          >
            Reactivate
          </Button>
        )}
        <ConfirmButton
          label="Delete"
          title={`Delete ${name}?`}
          description="Their profile, their todos, and their sessions go with them. This cannot be undone."
          confirmLabel="Delete user"
          destructive
          dialog={confirmed("delete", "Could not delete the user. Try again.", () => {
            remove.mutate({ params: { id: user.id } }, settled);
          })}
        />
      </div>
      {/* A change confirmed in a dialog says it failed there. */}
      <Failure message={state.value === "changeFailed" ? changeFailed : undefined} />
    </div>
  );
}

function Facts({
  title,
  children,
}: Readonly<{ title: string; children: ReactNode }>): ReactElement {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      <div className="rounded-xl border bg-card">{children}</div>
    </section>
  );
}

function FactList({ children }: Readonly<{ children: ReactNode }>): ReactElement {
  return <dl className="divide-y text-sm">{children}</dl>;
}

// The term keeps a narrow column, so its value reads next to it however wide the card is.
function Fact({ term, children }: Readonly<{ term: string; children: ReactNode }>): ReactElement {
  return (
    <div className="grid gap-x-4 gap-y-1 px-5 py-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function NoValue(): ReactElement {
  return <span className="text-muted-foreground">None</span>;
}

type Profile = NonNullable<User["profile"]>;

function teamValue(team: Profile["team"]): ReactNode {
  if (team === null) return <NoValue />;

  return labelOf("team", team);
}

function countryValue(country: Profile["country"]): ReactNode {
  if (country === null) return <NoValue />;

  return <CountryCell code={country} />;
}

function UserOverview({
  user,
  now,
  canChange,
}: Readonly<{ user: User; now: Date; canChange: boolean }>): ReactElement {
  const { profile } = user;

  return (
    <>
      <section aria-label="Summary" className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <UserAvatar user={user} className="size-16" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {/* Wrapped, not cut: for a User with no profile, their email is written nowhere else in full. */}
          <h2 className="text-xl font-semibold tracking-tight wrap-anywhere">{userLabel(user)}</h2>
          {profile !== null && (
            <p className="text-sm wrap-anywhere text-muted-foreground">{user.email}</p>
          )}
          <div className="mt-1 flex gap-2">
            <StatusBadge status={user.status} />
            <RoleBadge role={user.role} />
          </div>
        </div>
        {canChange && <UserActions user={user} />}
      </section>
      <Facts title="Profile">
        {profile === null && (
          <p className="px-5 py-3 text-sm text-muted-foreground">No profile yet.</p>
        )}
        {profile !== null && (
          <FactList>
            <Fact term="Team">{teamValue(profile.team)}</Fact>
            <Fact term="Job title">{profile.jobTitle || <NoValue />}</Fact>
            <Fact term="Country">{countryValue(profile.country)}</Fact>
          </FactList>
        )}
      </Facts>
      <Facts title="Activity">
        <FactList>
          <Fact term="Created">
            <DateCell date={user.createdAt} />
          </Fact>
          <Fact term="Onboarded">
            <OnboardedCell date={user.onboardedAt} />
          </Fact>
          <Fact term="Last sign-in">
            <TimeAgoCell date={user.lastSignInAt} now={now} />
          </Fact>
        </FactList>
      </Facts>
    </>
  );
}

/** `canChange` is false on the Admin's own page: they cannot change their own access. */
export function UserDetails({
  id,
  canChange,
}: Readonly<{ id: UserId; canChange: boolean }>): ReactElement {
  const user = useQuery(userQueryOptions(id));

  return matchQuery(user, {
    Error: ({ error }) => {
      if (error._tag === "UserNotFound") {
        return (
          <Empty className="border border-dashed">
            <EmptyHeader role="alert">
              <EmptyTitle>No such user</EmptyTitle>
              <EmptyDescription>They may have been removed, or the link is wrong.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <ButtonLink to="/admin/users" variant="outline" size="sm">
                See every user
              </ButtonLink>
            </EmptyContent>
          </Empty>
        );
      }

      return (
        <Empty className="border border-dashed">
          <EmptyHeader role="alert">
            <EmptyTitle>Could not load the user</EmptyTitle>
            <EmptyDescription>Check your connection and try again.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              size="sm"
              disabled={user.isFetching}
              onClick={async () => {
                await user.refetch();
              }}
            >
              Try again
            </Button>
          </EmptyContent>
        </Empty>
      );
    },
    // Relative dates count from when the User was fetched, so the render stays pure.
    Pending: () => (
      <>
        <output className="sr-only">Loading the user…</output>
        {/* As tall as a User with a profile at every width, so the page does not jump when they arrive. */}
        <div aria-hidden="true" className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Skeleton className="size-16 rounded-full" />
          <div className="flex flex-col gap-1">
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-5 w-56" />
            <Skeleton className="mt-1 h-5 w-28" />
          </div>
          {canChange && <Skeleton className="h-7 w-44 sm:hidden" />}
        </div>
        {[0, 1].map((section) => (
          <div key={section} aria-hidden="true" className="flex flex-col gap-2">
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-52 rounded-xl sm:h-34" />
          </div>
        ))}
      </>
    ),
    Success: ({ data }) => (
      <UserOverview user={data} now={new Date(user.dataUpdatedAt)} canChange={canChange} />
    ),
  });
}
