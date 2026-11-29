import type { ReactElement } from "react";
import { grantablePermissions } from "@quack/contracts/grants/grant";
import type { Grant } from "@quack/contracts/grants/grant";
import type { Permission } from "@quack/contracts/permission";
import { Button } from "@quack/ui/components/button";
import { Checkbox } from "@quack/ui/components/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@quack/ui/components/dialog";
import { Field, FieldLabel, FieldSet } from "@quack/ui/components/field";
import { useMutation } from "@tanstack/react-query";
import { Array as Arr } from "effect";
import { Fragment } from "react";

import { editGrantMachine, permissionsChange } from "#/features/grants/lib/edit-grant-machine.ts";
import { PermissionBadge } from "#/features/grants/lib/permission-badge.tsx";
import { api } from "#/lib/api.ts";
import { invalidating } from "#/lib/invalidate-queries.ts";
import { listOf, listParts } from "#/lib/list-of.ts";
import { useFsm } from "#/lib/use-fsm.ts";

const invalidateGrants = invalidating(api.grants.key());

/**
 * "Claude gains todos:delete and loses todos:write, from its next call.", in parts: words, and lists of Permissions,
 * which the dialog shows as badges.
 */
type SentencePart =
  | { readonly _tag: "Words"; readonly key: string; readonly text: string }
  | {
      readonly _tag: "Permissions";
      readonly key: string;
      readonly permissions: readonly Permission[];
    };

function words(key: string, text: string): SentencePart {
  return { _tag: "Words", key, text };
}

function changeSentence(
  name: string,
  added: readonly Permission[],
  removed: readonly Permission[],
): readonly SentencePart[] {
  const parts: SentencePart[] = [words("name", name)];

  if (added.length > 0) {
    parts.push(words("gains", " gains "), {
      _tag: "Permissions",
      key: "added",
      permissions: added,
    });
  }

  if (added.length > 0 && removed.length > 0) parts.push(words("and", " and"));

  if (removed.length > 0) {
    parts.push(words("loses", " loses "), {
      _tag: "Permissions",
      key: "removed",
      permissions: removed,
    });
  }

  parts.push(words("end", ", from its next call."));

  return parts;
}

function textOf(part: SentencePart): string {
  if (part._tag === "Words") return part.text;

  return listOf(part.permissions);
}

function badges(permissions: readonly Permission[]): readonly ReactElement[] {
  return listParts(permissions).map(({ separator, word }) => (
    <Fragment key={word}>
      {separator}
      <PermissionBadge permission={word} />
    </Fragment>
  ));
}

/**
 * The User chooses the Permissions of the Grant, fewer or more, then reviews what changes before it does: all at once,
 * on confirm. Never none, which revoking covers.
 */
export function EditGrantPermissions({ grant }: Readonly<{ grant: Grant }>): ReactElement {
  const { name } = grant.aiClient;
  const [state, send, can] = useFsm(editGrantMachine);
  const { ticked } = state.context;
  const step = state.context.closedOn ?? state.value;

  const change = useMutation(api.grants.changePermissions.mutationOptions(invalidateGrants));

  const { chosen, added, removed } = permissionsChange(grant.permissions, ticked);
  const title = `Change ${name}'s permissions?`;

  const sentence = changeSentence(name, added, removed);

  // As text for a screen reader and an agent.
  const consequence = sentence.map((part) => textOf(part)).join("");

  return (
    <Dialog
      open={state.value !== "closed"}
      onOpenChange={(next) => {
        // Closing while the request runs would hide whether it succeeded.
        if (change.isPending) return;
        change.reset();

        if (next) send({ held: grant.permissions, type: "open" });
        else send({ type: "close" });
      }}
    >
      <DialogTrigger
        render={<Button variant="outline" size="sm" aria-label={`Edit ${name}'s permissions`} />}
      >
        Edit
      </DialogTrigger>
      <DialogContent showCloseButton={false}>
        {step === "reviewing" && (
          <>
            <DialogHeader>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>
                {/* A badge is a box of its own, which a screen reader would set apart from the comma after it. */}
                <span className="sr-only">{consequence}</span>
                <span aria-hidden>
                  {sentence.map((part) => (
                    <Fragment key={part.key}>
                      {part._tag === "Words" && part.text}
                      {part._tag === "Permissions" && badges(part.permissions)}
                    </Fragment>
                  ))}
                </span>
              </DialogDescription>
            </DialogHeader>
            <p role="alert" className="text-sm text-destructive empty:hidden">
              {change.isError && `Could not change ${name}'s permissions. Try again.`}
            </p>
            <DialogFooter>
              <Button
                variant="outline"
                disabled={change.isPending}
                onClick={() => {
                  change.reset();
                  send({ type: "back" });
                }}
              >
                Back
              </Button>
              <Button
                disabled={change.isPending || !Arr.isReadonlyArrayNonEmpty(chosen)}
                onClick={() => {
                  if (!Arr.isReadonlyArrayNonEmpty(chosen)) return;
                  change.mutate(
                    { params: { id: grant.id }, payload: { permissions: chosen } },
                    {
                      onSuccess: () => {
                        send({ type: "close" });
                      },
                    },
                  );
                }}
                data-agent-confirm={`${title} ${consequence}`}
              >
                Confirm
              </Button>
            </DialogFooter>
          </>
        )}
        {step !== "reviewing" && (
          <>
            <DialogHeader>
              <DialogTitle>Edit {name}&apos;s permissions</DialogTitle>
              <DialogDescription>
                What {name} may do for you. To lose every one, revoke it instead.
              </DialogDescription>
            </DialogHeader>
            <FieldSet className="gap-3">
              {grantablePermissions.map((permission) => (
                <Field key={permission} orientation="horizontal">
                  <Checkbox
                    checked={ticked.has(permission)}
                    onCheckedChange={(checked) => {
                      send({ on: checked === true, permission, type: "toggle" });
                    }}
                  />
                  <FieldLabel>
                    <code>{permission}</code>
                  </FieldLabel>
                </Field>
              ))}
            </FieldSet>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
              <Button
                disabled={!can({ held: grant.permissions, type: "review" })}
                onClick={() => send({ held: grant.permissions, type: "review" })}
              >
                Review
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
