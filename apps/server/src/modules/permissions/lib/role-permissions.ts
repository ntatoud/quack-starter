import { Permission } from "@quack/contracts/permission";
import { TodosPermission } from "@quack/contracts/todos/todos-permissions";
import type { Role } from "@quack/contracts/identity/user";

const permissionsOf: Readonly<Record<Role, ReadonlySet<Permission>>> = {
  admin: new Set(Permission.literals),
  user: new Set(TodosPermission.literals),
};

export function rolePermissions(role: Role): ReadonlySet<Permission> {
  return permissionsOf[role];
}
