import type { ReactElement } from "react";
import type { User } from "@quack/contracts/identity/user";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuItem,
  MenuGroupLabel,
  MenuSeparator,
  MenuTrigger,
} from "@quack/ui/components/menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@quack/ui/components/sidebar";
import { Link } from "@tanstack/react-router";
import { ChevronsUpDownIcon, LogOutIcon, SettingsIcon } from "lucide-react";

import { signOutFailed, signOutLabel, useSignOut } from "#/features/identity/lib/use-sign-out.ts";
import { fullName, UserAvatar } from "#/features/users/index.ts";

function menuSideOf(isMobile: boolean, sidebarSide: "left" | "right"): "bottom" | "left" | "right" {
  if (isMobile) {
    return "bottom";
  }

  if (sidebarSide === "right") return "left";

  return "right";
}

function displayName({ email, profile }: typeof User.Encoded): string {
  if (profile) return fullName(profile);

  return email;
}

function UserIdentity({
  currentUser,
}: Readonly<{ currentUser: typeof User.Encoded }>): ReactElement {
  const { email, profile } = currentUser;

  return (
    <>
      <UserAvatar user={currentUser} />
      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{displayName(currentUser)}</span>
        {profile && <span className="truncate text-xs text-muted-foreground">{email}</span>}
      </div>
    </>
  );
}

/** `sidebarSide` is the side of the sidebar it sits in: on a desktop, it opens away from it. */
export function UserMenu({
  currentUser,
  sidebarSide,
}: Readonly<{
  currentUser: typeof User.Encoded;
  sidebarSide: "left" | "right";
}>): ReactElement {
  const { isMobile } = useSidebar();
  const signOut = useSignOut();

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <Menu
          onOpenChange={(open) => {
            if (open && signOut.isError) signOut.reset();
          }}
        >
          <MenuTrigger
            render={
              <SidebarMenuButton
                size="lg"
                tooltip={displayName(currentUser)}
                className="data-open:bg-sidebar-accent data-open:text-sidebar-accent-foreground"
              />
            }
          >
            <UserIdentity currentUser={currentUser} />
            <ChevronsUpDownIcon className="ml-auto" />
          </MenuTrigger>
          <MenuContent
            side={menuSideOf(isMobile, sidebarSide)}
            align="end"
            sideOffset={4}
            className="w-(--anchor-width) min-w-56 rounded-lg"
          >
            <MenuGroup>
              <MenuGroupLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm text-foreground">
                  <UserIdentity currentUser={currentUser} />
                </div>
              </MenuGroupLabel>
            </MenuGroup>
            <MenuSeparator />
            <MenuGroup>
              <MenuItem render={<Link to="/app/settings/profile" />}>
                <SettingsIcon />
                Settings
              </MenuItem>
            </MenuGroup>
            <MenuSeparator />
            {/* Stays open on click, so a failed sign-out is said where it was asked. */}
            <MenuItem
              closeOnSelect={false}
              disabled={signOut.isPending}
              onSelect={() => {
                signOut.mutate();
              }}
            >
              <LogOutIcon />
              {signOutLabel(signOut)}
            </MenuItem>
            {signOut.isError && (
              <p role="alert" className="px-2 py-1.5 text-xs text-destructive">
                {signOutFailed}
              </p>
            )}
          </MenuContent>
        </Menu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
