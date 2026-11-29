import type { Role } from "@quack/contracts/identity/user";

export function isAdmin(user: { readonly role: Role }): boolean {
  return user.role === "admin";
}
