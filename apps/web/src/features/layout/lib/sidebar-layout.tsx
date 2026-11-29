import { SidebarInset, SidebarProvider } from "@quack/ui/components/sidebar";
import { Outlet } from "@tanstack/react-router";
import { createContext, use } from "react";
import type { ReactNode, ReactElement } from "react";

import type { LinkTarget } from "#/features/layout/lib/sidebar-link.tsx";
import { Sidebar } from "#/features/layout/lib/sidebar.tsx";
import { useSidebarFrame } from "#/features/layout/lib/sidebar-frame.tsx";

// `null` where the sidebar is the navigation on a phone too.
const MobileHeader = createContext<{ readonly actions: ReactNode } | null>(null);

function mobileHeaderOf(tabBar: ReactNode, actions: ReactNode): ReturnType<typeof useMobileHeader> {
  if (tabBar === undefined) return null;

  return { actions };
}

/** What the top bar of a page shows on a phone, when a tab bar takes the place of the sidebar there. */
export function useMobileHeader(): { readonly actions: ReactNode } | null {
  return use(MobileHeader);
}

/**
 * The pages under a sidebar, which links to `home` from its logo and lists `nav`. With a `tabBar`, a phone shows it in
 * place of the sidebar, and `headerActions` on the right of the top bar of each page.
 */
export function SidebarLayout({
  home,
  nav,
  tabBar,
  headerActions,
}: Readonly<{
  home: LinkTarget;
  nav: ReactNode;
  tabBar?: ReactNode;
  headerActions?: ReactNode;
}>): ReactElement {
  const { defaultOpen, side } = useSidebarFrame();
  const sidebar = <Sidebar home={home}>{nav}</Sidebar>;

  return (
    <SidebarProvider defaultOpen={defaultOpen}>
      {/* The sidebar keeps its room with a spacer in the flow: its place in the DOM says on which side. */}
      {side === "left" && sidebar}
      {/* A flex item is as wide as its content by default: a wide table would push the page past the window. */}
      <SidebarInset className="min-w-0">
        <MobileHeader value={mobileHeaderOf(tabBar, headerActions)}>
          <Outlet />
        </MobileHeader>
        {tabBar}
      </SidebarInset>
      {side === "right" && sidebar}
    </SidebarProvider>
  );
}
