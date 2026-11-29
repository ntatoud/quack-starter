import type { Role } from "@quack/contracts/identity/user";

export const isAdmin = (user: { readonly role: Role }): boolean => user.role === "admin";
