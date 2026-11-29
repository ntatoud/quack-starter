import { DateTime } from "effect";

/** Every seeded date is before it, so a seed gives the same data whatever day it runs. */
export const seedDate = DateTime.makeUnsafe("2026-06-01T00:00:00Z");
