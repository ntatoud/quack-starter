/** The Preferences of the device, and their settings section: depends on no feature. */
export {
  cookiePreferences,
  createPreferences,
  type PreferenceValues,
  type Preferences,
  PreferencesContext,
  type StorageOf,
  usePreferences,
  useSidebarSide,
} from "#/features/preferences/lib/preferences.ts";

export { PreferencesSettingsPage } from "#/features/preferences/lib/preferences-settings-page.tsx";
