import type { ReactElement } from "react";
import type { Permission } from "@quack/contracts/permission";
import { Badge } from "@quack/ui/components/badge";

// What a delete removes, a User cannot get back.
function variantOf(permission: Permission): "destructive" | "secondary" {
  if (permission.endsWith(":delete")) return "destructive";

  return "secondary";
}

export function PermissionBadge({
  permission,
}: Readonly<{ permission: Permission }>): ReactElement {
  return <Badge variant={variantOf(permission)}>{permission}</Badge>;
}
