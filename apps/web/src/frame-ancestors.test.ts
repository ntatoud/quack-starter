import { describe, expect, it, vi } from "vite-plus/test";

import { pageHeaders } from "#/frame-ancestors.ts";
import { routeTree } from "#/routeTree.gen.ts";

vi.setConfig({ testTimeout: 5000 });

describe("the response of every page", () => {
  it("forbids any site to frame it, so no page is approved under a decoy", () => {
    expect.hasAssertions();

    expect(routeTree.options.headers).toBe(pageHeaders);
    expect(pageHeaders()).toStrictEqual({ "Content-Security-Policy": "frame-ancestors 'none'" });
  });
});
