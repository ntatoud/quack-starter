import { setPlatform } from "@ui-sdk/core/testing";

declare global {
  var __UI_SDK_STRICT__: boolean | undefined;
}

// Development warnings from ui-sdk fail the test.
globalThis.__UI_SDK_STRICT__ = true;

// Shortcuts read Control, not Command, whatever machine runs the tests; a test that sets another platform restores this one when it ends.
setPlatform("other");
