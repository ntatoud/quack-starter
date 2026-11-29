import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactElement, ReactNode } from "react";

import { createPreferences, PreferencesContext } from "#/features/preferences/index.ts";
import type { PreferenceValues, Preferences } from "#/features/preferences/index.ts";

export interface TestProviders {
  readonly Providers: ({ children }: { readonly children: ReactNode }) => ReactElement;
  readonly preferences: Preferences;
  readonly queryClient: QueryClient;
}

export function testProviders(values: Partial<PreferenceValues> = {}): TestProviders {
  const queryClient = new QueryClient();
  const preferences = createPreferences();

  if (values.colorScheme !== undefined) preferences.colorScheme.set(values.colorScheme);

  if (values.sidebarSide !== undefined) preferences.sidebarSide.set(values.sidebarSide);

  function Providers({ children }: Readonly<{ children: ReactNode }>): ReactElement {
    return (
      <QueryClientProvider client={queryClient}>
        <PreferencesContext value={preferences}>{children}</PreferencesContext>
      </QueryClientProvider>
    );
  }

  return { Providers, preferences, queryClient };
}
