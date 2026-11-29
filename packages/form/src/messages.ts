import type { ValidationError } from "@tanstack/react-form";

function isText(error: ValidationError): error is string {
  return typeof error === "string";
}

function isMessage(error: ValidationError): error is Message {
  return (
    typeof error === "object" && error !== null && (!("message" in error) || isText(error.message))
  );
}

export interface Message {
  readonly message?: string;
}

export type IssuesByPath = Readonly<Record<string, readonly Message[]>>;

/** Schema validators report their issues by path; a function validator reports a string, or nothing. */
export function isIssuesByPath(error: ValidationError): error is IssuesByPath {
  return typeof error === "object" && error !== null;
}

/** Schema validators report issues; function validators may return a plain string. */
export function toMessage(error: ValidationError): Message | undefined {
  if (isText(error)) return { message: error };

  if (isMessage(error)) return error;

  return undefined;
}
