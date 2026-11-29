import type { ReactElement } from "react";
import { ButtonLink } from "#/components/button-link.tsx";

/** What a Password Reset link that was used, has expired, or never existed leads to. */
export function ExpiredResetLink(): ReactElement {
  return (
    <div className="flex flex-col gap-4">
      <output className="block text-sm">This link has expired or was already used.</output>
      <ButtonLink to="/forgot-password">Ask for a new link</ButtonLink>
    </div>
  );
}
