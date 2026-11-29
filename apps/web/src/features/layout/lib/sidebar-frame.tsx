import { createContext, use } from "react";
import type { ReactNode, ReactElement } from "react";

type SidebarSide = "left" | "right";

/** What the sidebars of every page have in common, which the route above them gives. */
interface SidebarFrameProps {
  /** Whether the sidebar starts open, as the User last left it. */
  readonly defaultOpen: boolean;
  readonly side: SidebarSide;
  readonly onSideChange: (side: SidebarSide) => void;
  /** What sits at the bottom of the sidebar, such as the menu of the Current User. */
  readonly footer: ReactNode;
}

const SidebarFrameContext = createContext<SidebarFrameProps | null>(null);

function SidebarFrame({
  children,
  ...frame
}: SidebarFrameProps & { readonly children: ReactNode }): ReactElement {
  return <SidebarFrameContext value={frame}>{children}</SidebarFrameContext>;
}

function useSidebarFrame(): SidebarFrameProps {
  const frame = use(SidebarFrameContext);

  if (frame === null) throw new Error("A SidebarLayout renders inside a SidebarFrame.");

  return frame;
}

export { SidebarFrame, useSidebarFrame };

export type { SidebarFrameProps, SidebarSide };
