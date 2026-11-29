import { describe, expect, it, vi } from "vite-plus/test";

import { routeTree } from "#/routeTree.gen.ts";

vi.setConfig({ testTimeout: 5000 });

describe("the response of every page", () => {
  it("forbids any site to frame it, so no page is approved under a decoy", async () => {
    expect.hasAssertions();

    const headers = await routeTree.options.headers?.({} as never);

    expect(headers).toStrictEqual({ "Content-Security-Policy": "frame-ancestors 'none'" });
  });
});
