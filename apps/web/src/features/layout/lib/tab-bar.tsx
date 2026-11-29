import { Link } from "@tanstack/react-router";
import type { ReactNode, ReactElement } from "react";

import type { LinkTarget } from "#/features/layout/lib/sidebar-link.tsx";

/** The pages of the app at the bottom of a phone's screen, where the sidebar is on a wider one: a `Tab` each. */
export function TabBar({ children }: Readonly<{ children: ReactNode }>): ReactElement {
  return (
    <nav
      aria-label="Main"
      // Sticks to the bottom of the window as the page scrolls, and lifts above the home indicator of an iPhone. On
      // the surface of the sidebar, whose place it takes on a phone, see-through as shadcn's translucent menus: the blur
      // sits on a layer of its own, behind the tabs.
      className="sticky bottom-0 z-10 mt-auto border-t border-sidebar-border bg-sidebar/70 pb-[env(safe-area-inset-bottom)] text-sidebar-foreground shadow-[0_-4px_16px_-8px_rgb(0_0_0/0.12)] before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:backdrop-blur-2xl before:backdrop-saturate-150 md:hidden"
    >
      <ul className="flex">{children}</ul>
    </nav>
  );
}

/** Current on `to` and the pages under it, or on `to` alone when `exact`. */
export function Tab({
  to,
  exact = false,
  icon,
  label,
}: Readonly<{
  to: LinkTarget;
  exact?: boolean;
  icon: ReactNode;
  label: string;
}>): ReactElement {
  return (
    <li className="flex-1">
      <Link
        to={to}
        activeOptions={{ exact }}
        className="flex h-14 flex-col items-center justify-center gap-1 text-[0.6875rem] font-medium text-muted-foreground outline-hidden transition-colors focus-visible:bg-sidebar-accent aria-[current=page]:text-sidebar-foreground [&_svg]:size-5"
      >
        {icon}
        {label}
      </Link>
    </li>
  );
}
