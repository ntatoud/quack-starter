import { useSelector } from "@tanstack/react-form";
import type { ValidationError } from "@tanstack/react-form";
import { Effect } from "effect";
import { useState } from "react";
import type { ComponentProps, SubmitEvent, ReactElement } from "react";

import { useFormContext } from "#/context.ts";
import { ErrorMessages, ErrorText } from "#/field-control-error.tsx";
import { FieldRefusedError } from "#/field-refused.ts";
import { isIssuesByPath, toMessage } from "#/messages.ts";
import type { Message } from "#/messages.ts";
import { SubmitFailedError } from "#/submit-failed.ts";

/** The issues of the form itself have the empty path; a `SubmitFailedError` is stored as its message. */
function toFormMessages(error: ValidationError): (Message | undefined)[] {
  if (isIssuesByPath(error)) return [...(error[""] ?? [])];

  return [toMessage(error)];
}

export function Form({
  children,
  className,
  id,
}: Pick<ComponentProps<"form">, "children" | "className" | "id">): ReactElement {
  const form = useFormContext();

  const errors = useSelector(form.store, (state): ValidationError[] => state.errors).flatMap(
    (issue) => toFormMessages(issue),
  );

  const values = useSelector(form.store, (state) => state.values);
  const [announcement, setAnnouncement] = useState({ text: "", values });

  // An edit makes it out of date for good: a reset can bring back the very values it was about.
  if (announcement.text !== "" && announcement.values !== values) {
    setAnnouncement({ text: "", values });
  }

  // Filled a frame after the submit emptied it, so a screen reader sees a change and says the same text again.
  function announce(messages: readonly (Message | undefined)[]): void {
    const text = messages.flatMap((issue) => issue?.message ?? []).join(". ");
    requestAnimationFrame(() => {
      setAnnouncement({ text, values: form.state.values });
    });
  }

  // As a server error of the field, which TanStack Form clears once the field holds a valid value again.
  function refuseField(element: HTMLFormElement, error: FieldRefusedError): void {
    form.setErrorMap({ onServer: { fields: { [error.field]: error.message } } });
    // A frame later, once the field shows the error it describes itself with.
    requestAnimationFrame(() => {
      const control = element.querySelector<HTMLElement>(`[name="${CSS.escape(error.field)}"]`);

      if (control === null || control === document.activeElement) announce([error]);
      else control.focus();
    });
  }

  function submit(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault();

    // The button is unavailable while a submission runs; a script or another control may still submit.
    if (form.state.isSubmitting) return;
    const element = event.currentTarget;

    function announceInvalid(): void {
      const invalid = element.querySelector<HTMLElement>('[aria-invalid="true"]');

      if (invalid === null) {
        announce(form.state.errors.flatMap((issue) => toFormMessages(issue)));
      } else if (invalid === document.activeElement) {
        // Enter was pressed in the field. Focusing the focused element says nothing.
        const fieldMeta: Record<string, { errors: unknown[] } | undefined> = form.state.fieldMeta;

        announce(
          (fieldMeta[invalid.getAttribute("name") ?? ""]?.errors ?? []).map((issue) =>
            toMessage(issue),
          ),
        );
      } else {
        invalid.focus();
      }
    }

    async function settle(): Promise<void> {
      try {
        await form.handleSubmit();
      } catch (error) {
        if (error instanceof FieldRefusedError) {
          refuseField(element, error);
        } else if (error instanceof SubmitFailedError) {
          form.setErrorMap({ onServer: error.message });
          announce([error]);
        } else {
          reportError(error);
        }

        return;
      }

      if (!form.state.isSubmitSuccessful) announceInvalid();
    }

    setAnnouncement({ text: "", values });
    Effect.runFork(Effect.promise(settle));
  }

  return (
    // The schema validates, with its own messages, so the browser's validation is off.
    <form id={id} className={className} noValidate onSubmit={submit}>
      {children}
      {errors.length > 0 && (
        <ErrorText>
          <ErrorMessages errors={errors} />
        </ErrorText>
      )}
      <output className="sr-only">{announcement.text}</output>
    </form>
  );
}
