/** The frame of every page, which depends on no feature: a route composes it with the features it needs. */
export { RootBody, RootDocument } from "#/features/layout/lib/root-document.tsx";

export { NotFound } from "#/features/layout/lib/not-found.tsx";

export { GuestLayout } from "#/features/layout/lib/guest-layout.tsx";

export { SidebarFrame } from "#/features/layout/lib/sidebar-frame.tsx";

export { readSidebarOpen } from "#/features/layout/lib/sidebar-open.ts";

export { SidebarLayout } from "#/features/layout/lib/sidebar-layout.tsx";

export { SidebarSection } from "#/features/layout/lib/sidebar.tsx";

export { SidebarExternalLink, SidebarLink } from "#/features/layout/lib/sidebar-link.tsx";

export { Tab, TabBar } from "#/features/layout/lib/tab-bar.tsx";

export { PageHeader } from "#/features/layout/lib/page-header.tsx";

export { PageContent } from "#/features/layout/lib/page-content.tsx";

export { pageTitle, usePageTitle } from "#/features/layout/lib/page-title.ts";
