import { createColorScheme, createCookieStorage, createPreference } from "@ui-sdk/core";
import type { ColorScheme, Preference, ValueStorage } from "@ui-sdk/core";
import { usePreference } from "@ui-sdk/react/preferences";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { constUndefined } from "effect/Function";
import { createContext, use } from "react";

type StorageOf = (name: string) => ValueStorage;

interface WithStorage {
  readonly storage?: ValueStorage;
}

function storageOption(storageOf: StorageOf | undefined, name: string): WithStorage {
  if (storageOf === undefined) return {};

  return { storage: storageOf(name) };
}

/** Without a storage, a choice lasts until the page closes, as in a test. */
function createPreferences(storageOf?: StorageOf): Preferences {
  return {
    colorScheme: createColorScheme({ global: true, ...storageOption(storageOf, "color-scheme") }),
    sidebarSide: createPreference({
      attribute: "data-sidebar-side",
      defaultValue: "left",
      values: ["left", "right"],
      ...storageOption(storageOf, "sidebar-side"),
    }),
  };
}

interface Preferences {
  readonly colorScheme: ColorScheme;
  readonly sidebarSide: Preference<"left" | "right">;
}

type PreferenceValues = {
  readonly [Key in keyof Preferences]: ReturnType<Preferences[Key]["get"]>["value"];
};

// The browser storage reads `document.cookie` itself.
const requestCookie = createIsomorphicFn()
  .server(() => getRequestHeader("cookie"))
  .client(constUndefined);

/**
 * In cookies, not in the browser storage: the server render reads them, so it draws the page as the browser will.
 * Created once per request on the server, so a visitor never gets the choices of another.
 */
function cookiePreferences(): Preferences {
  const cookie = requestCookie() ?? null;

  return createPreferences((name) => createCookieStorage(name, { cookie }));
}

const PreferencesContext = createContext<Preferences | null>(null);

function usePreferences(): Preferences {
  const preferences = use(PreferencesContext);

  if (preferences === null) throw new Error("usePreferences needs a PreferencesContext.");

  return preferences;
}

function useSidebarSide(): "left" | "right" {
  return usePreference(usePreferences().sidebarSide).value;
}

export { cookiePreferences, createPreferences, PreferencesContext, usePreferences, useSidebarSide };

export type { PreferenceValues, Preferences, StorageOf };
