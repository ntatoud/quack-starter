import type { ReactNode, ReactElement } from "react";
import { Text as EmailText } from "react-email";

function colorOf(muted: boolean): string {
  if (muted) return "text-muted-foreground";

  return "text-foreground";
}

export function Text({
  muted = false,
  children,
}: Readonly<{
  muted?: boolean;
  children: ReactNode;
}>): ReactElement {
  return <EmailText className={`${colorOf(muted)} my-3 text-sm leading-6`}>{children}</EmailText>;
}
