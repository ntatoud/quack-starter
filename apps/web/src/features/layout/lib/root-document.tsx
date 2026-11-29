import { Toaster } from "@quack/ui/components/toast";
import { HeadContent, Scripts } from "@tanstack/react-router";
import { Preferences } from "@ui-sdk/react/preferences";
import { lazy, Suspense } from "react";
import type { ComponentProps, ReactNode, ReactElement } from "react";

// Out of the production bundle: the build replaces import.meta.env.DEV with false and drops the import.
const Devtools =
  import.meta.env.DEV &&
  lazy(async () => {
    const { Devtools: component } = await import("#/features/layout/lib/devtools.tsx");

    return { default: component };
  });

/**
 * What every page renders in its body, with each of `preferences` on its `data-*` attribute. A test renders the app
 * with it alone, in the page it runs in.
 */
export function RootBody({
  preferences,
  children,
}: Readonly<{
  preferences: ComponentProps<typeof Preferences>["preferences"];
  children: ReactNode;
}>): ReactElement {
  return (
    <Preferences preferences={preferences}>
      {children}
      <Toaster />
    </Preferences>
  );
}

/** The whole page. `colorScheme` is the value of the Preference of the theme, which the server render writes. */
export function RootDocument({
  colorScheme,
  preferences,
  children,
}: Readonly<{
  colorScheme: string;
  preferences: ComponentProps<typeof Preferences>["preferences"];
  children: ReactNode;
}>): ReactElement {
  return (
    // `Preferences` keeps the attribute current in the browser; the server render, which runs no effect, writes it here.
    <html lang="en" data-color-scheme={colorScheme}>
      <head>
        <meta charSet="utf-8" />
        <HeadContent />
      </head>
      <body>
        <RootBody preferences={preferences}>
          {children}
          {Devtools !== false && (
            <Suspense>
              <Devtools />
            </Suspense>
          )}
        </RootBody>
        <Scripts />
      </body>
    </html>
  );
}
