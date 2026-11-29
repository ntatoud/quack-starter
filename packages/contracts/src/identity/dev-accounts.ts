import type { Role } from "#/identity/user.ts";

/** Offered by the sign-in page of the dev build. */
export const devPassword = "quack-password";

export const devAccounts: Readonly<Record<Role, string>> = {
  admin: "admin@quack.dev",
  user: "user@quack.dev",
};
