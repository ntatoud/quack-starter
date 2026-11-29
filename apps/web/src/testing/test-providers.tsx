import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

import { createPreferences, PreferencesContext } from "#/features/preferences/index.ts";
import type { PreferenceValues } from "#/features/preferences/index.ts";

export const testProviders = (values: Partial<PreferenceValues> = {}) => {
  const queryClient = new QueryClient();
  const preferences = createPreferences();

  if (values.colorScheme !== undefined) preferences.colorScheme.set(values.colorScheme);

  if (values.sidebarSide !== undefined) preferences.sidebarSide.set(values.sidebarSide);

  function Providers({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <PreferencesContext value={preferences}>{children}</PreferencesContext>
      </QueryClientProvider>
    );
  }

  return { queryClient, preferences, Providers };
};
