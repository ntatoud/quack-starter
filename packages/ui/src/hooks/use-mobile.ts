import { useSyncExternalStore } from "react";

let mobileQuery: MediaQueryList | null = null;

function getMobileQuery(): MediaQueryList {
  return (mobileQuery ??= globalThis.matchMedia("(max-width: 767px)"));
}

function subscribe(onChange: () => void) {
  const query = getMobileQuery();
  query.addEventListener("change", onChange);

  return (): void => {
    query.removeEventListener("change", onChange);
  };
}

export function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => getMobileQuery().matches,
    () => false,
  );
}
