import { brand } from "@quack/brand/brand";
import { Logo } from "@quack/brand/logo";
import {
  Sidebar as SidebarPanel,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@quack/ui/components/sidebar";
import { Link } from "@tanstack/react-router";
import type { ReactNode, ReactElement } from "react";

import { useSidebarFrame } from "#/features/layout/lib/sidebar-frame.tsx";
import type { LinkTarget } from "#/features/layout/lib/sidebar-link.tsx";
import { SidebarContentWithMenu } from "#/features/layout/lib/sidebar-menu.tsx";

export function Sidebar({
  home,
  children,
}: Readonly<{
  home: LinkTarget;
  children: ReactNode;
}>): ReactElement {
  const { state, isMobile, setOpenMobile } = useSidebar();
  const { side, footer } = useSidebarFrame();
  const collapsed = state === "collapsed" && !isMobile;

  return (
    <SidebarPanel side={side} collapsible="icon">
      <SidebarHeader className="flex-row items-center gap-2 overflow-hidden">
        <SidebarTrigger className="size-8 shrink-0" />
        <Link
          to={home}
          aria-label={`${brand.name}, home`}
          className="rounded-md px-1 transition-opacity duration-200 ease-out outline-hidden focus-visible:ring-2 focus-visible:ring-sidebar-ring group-data-[collapsible=icon]:opacity-0"
          inert={collapsed}
          onClick={() => {
            setOpenMobile(false);
          }}
        >
          <Logo />
        </Link>
      </SidebarHeader>
      <SidebarContentWithMenu>{children}</SidebarContentWithMenu>
      <SidebarFooter>{footer}</SidebarFooter>
      <SidebarRail />
    </SidebarPanel>
  );
}

export function SidebarSection({
  label,
  className,
  children,
}: Readonly<{
  label?: string;
  className?: string;
  children: ReactNode;
}>): ReactElement {
  return (
    <SidebarGroup className={className}>
      {label !== undefined && <SidebarGroupLabel>{label}</SidebarGroupLabel>}
      <SidebarGroupContent>
        <SidebarMenu>{children}</SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}
