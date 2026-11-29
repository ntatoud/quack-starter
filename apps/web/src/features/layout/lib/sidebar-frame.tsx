import { createContext, use } from "react";
import type { ReactNode } from "react";

export type SidebarSide = "left" | "right";

/** What the sidebars of every page have in common, which the route above them gives. */
export interface SidebarFrameProps {
  /** Whether the sidebar starts open, as the User last left it. */
  readonly defaultOpen: boolean;
  readonly side: SidebarSide;
  readonly onSideChange: (side: SidebarSide) => void;
  /** What sits at the bottom of the sidebar, such as the menu of the Current User. */
  readonly footer: ReactNode;
}

const SidebarFrameContext = createContext<SidebarFrameProps | null>(null);

export function SidebarFrame({ children, ...frame }: SidebarFrameProps & { children: ReactNode }) {
  return <SidebarFrameContext value={frame}>{children}</SidebarFrameContext>;
}

export const useSidebarFrame = (): SidebarFrameProps => {
  const frame = use(SidebarFrameContext);

  if (frame === null) throw new Error("A SidebarLayout renders inside a SidebarFrame.");

  return frame;
};
