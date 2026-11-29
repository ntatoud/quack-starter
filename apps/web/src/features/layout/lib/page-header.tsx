import { Button } from "@quack/ui/components/button";
import { SidebarTrigger } from "@quack/ui/components/sidebar";
import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { ArrowLeftIcon } from "lucide-react";
import type { ReactNode, ReactElement } from "react";

import { AppBreadcrumb } from "#/features/layout/lib/breadcrumb.tsx";
import type { Crumb } from "#/features/layout/lib/breadcrumb.tsx";
import { useMobileHeader } from "#/features/layout/lib/sidebar-layout.tsx";
import type { LinkTarget } from "#/features/layout/lib/sidebar-link.tsx";
import { inBackground } from "#/lib/in-background.ts";

function fallbackOf(back: true | { readonly fallback: LinkTarget }): LinkTarget {
  if (back === true) return "/app";

  return back.fallback;
}

/** Back to the page before, or to `fallback` when the app was opened on this one. */
function BackButton({ fallback }: Readonly<{ fallback: LinkTarget }>): ReactElement {
  const router = useRouter();
  const navigate = useNavigate();
  const canGoBack = useCanGoBack();

  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Back"
      className="md:-ml-1.5"
      onClick={() => {
        if (canGoBack) {
          router.history.back();
        } else {
          inBackground(navigate({ to: fallback }));
        }
      }}
    >
      <ArrowLeftIcon aria-hidden />
    </Button>
  );
}

/**
 * The top bar of a page: a Back button when `back` is set, the breadcrumb, then `children`, such as a count, next to
 * the title it counts. `back` names where Back leads on a page the app was opened on, `/app` when it is `true`.
 */
export function PageHeader({
  title,
  trail,
  back = false,
  children,
}: Readonly<{
  title: string;
  trail?: readonly Crumb[];
  back?: boolean | { readonly fallback: LinkTarget };
  children?: ReactNode;
}>): ReactElement {
  const mobileHeader = useMobileHeader();

  return (
    <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-4 md:px-6">
      {/* Pulled out by their padding, so the icon, not the button, lines up with what the page shows. */}
      {mobileHeader === null && <SidebarTrigger className="-ml-1.5 md:hidden" />}
      {back !== false && <BackButton fallback={fallbackOf(back)} />}
      <AppBreadcrumb title={title} trail={trail} />
      {children}
      {mobileHeader !== null && Boolean(mobileHeader.actions) && (
        <div className="ml-auto flex items-center gap-1 md:hidden">{mobileHeader.actions}</div>
      )}
    </header>
  );
}
