import { Menu, MenuContent, MenuItem, createMenuController } from "@quack/ui/components/menu";
import { SidebarContent } from "@quack/ui/components/sidebar";
import { PanelLeftIcon, PanelRightIcon } from "lucide-react";
import { useMemo } from "react";
import type { ReactNode, ReactElement } from "react";

import { useSidebarFrame } from "#/features/layout/lib/sidebar-frame.tsx";
import { inBackground } from "#/lib/in-background.ts";

const otherSideOf = { left: "right", right: "left" } satisfies Record<string, "left" | "right">;

/** The content of the sidebar, whose empty space opens a menu to move the sidebar to the other side. */
export function SidebarContentWithMenu({
  children,
}: Readonly<{ children: ReactNode }>): ReactElement {
  const { side, onSideChange } = useSidebarFrame();
  const isRightSidebar = side === "right";
  const otherSide = otherSideOf[side];
  const controller = useMemo(() => createMenuController(), []);

  return (
    <Menu controller={controller}>
      <SidebarContent
        onContextMenu={(event) => {
          // A link or a button keeps the menu of the browser (open in a new tab, copy the address), which a
          // context trigger would replace: so the menu opens from here, where the target can be read.
          if (event.target instanceof Element && event.target.closest("a, button")) return;
          event.preventDefault();
          inBackground(
            controller.open({
              anchor: { getBoundingClientRect: () => new DOMRect(event.clientX, event.clientY) },
            }),
          );
        }}
      >
        {children}
      </SidebarContent>
      <MenuContent align="start" alignOffset={4} side="right">
        <MenuItem
          onSelect={() => {
            onSideChange(otherSide);
          }}
        >
          {isRightSidebar && <PanelLeftIcon />}
          {!isRightSidebar && <PanelRightIcon />}
          {`Move ${otherSide}`}
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}
