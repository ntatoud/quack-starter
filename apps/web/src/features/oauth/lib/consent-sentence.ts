import type { Permission } from "@quack/contracts/permission";

import { listOf } from "#/lib/list-of.ts";

/**
 * What the request asks of the User: a first Grant, more than the Grant they gave (`added`), or that Grant
 * again with nothing new.
 */
export type ConsentAsk =
  | { readonly _tag: "First" }
  | { readonly _tag: "More"; readonly added: readonly Permission[] }
  | { readonly _tag: "Again" };

export function consentAsk({
  permissions,
  grantedPermissions,
}: {
  readonly permissions: readonly Permission[];
  readonly grantedPermissions: readonly Permission[] | null;
}): ConsentAsk {
  if (grantedPermissions === null) return { _tag: "First" };
  const added = permissions.filter((permission) => !grantedPermissions.includes(permission));

  if (added.length > 0) return { _tag: "More", added };

  return { _tag: "Again" };
}

/**
 * The centrepiece of the consent page: "Claude, from claude.ai, wants todos:list and todos:write", or for
 * more than a Grant the User gave, only what it adds: "now also wants todos:write".
 */
export function consentSentence(
  aiClient: { readonly name: string; readonly host: string },
  permissions: readonly Permission[],
  ask: ConsentAsk,
): string {
  const from = `${aiClient.name}, from ${aiClient.host},`;

  if (ask._tag === "More") return `${from} now also wants ${listOf(ask.added)}`;

  return `${from} wants ${listOf(permissions)}`;
}
