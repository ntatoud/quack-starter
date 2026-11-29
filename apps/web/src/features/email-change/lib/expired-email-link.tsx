import type { ReactElement } from "react";
import { ButtonLink } from "#/components/button-link.tsx";

/** What an Email Change link that was used, cancelled, replaced, or has expired leads to. */
export function ExpiredEmailLink(): ReactElement {
  return (
    <div className="flex flex-col gap-4">
      <output className="block text-sm">
        This link has expired or was already used. Your email has not changed.
      </output>
      <ButtonLink to="/app/settings/email">Ask for a new link</ButtonLink>
    </div>
  );
}
