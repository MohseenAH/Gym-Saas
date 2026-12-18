import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config, proxy } from "@/proxy";

const request = (path: string, method = "GET") =>
  new NextRequest(new URL(path, "https://gymapra.com"), { method });
const matches = (url: string) => unstable_doesMiddlewareMatch({ config, nextConfig: {}, url });

describe("Coming Soon proxy", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("serves a standalone, uncached document and permits its assets", async () => {
    vi.stubEnv("COMING_SOON_MODE", "true");
    expect(matches("/")).toBe(true);
    const response = await proxy(request("/"));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const html = await response.text();
    expect(html).toContain("Coming soon.");
    for (const [, path] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
      expect(matches(path), path).toBe(false);
    }
  });

  it.each(["/login", "/auth/callback?code=test", "/app", "/portal/g/dashboard", "/invite/staff/file.png"])(
    "redirects %s without forwarding its query",
    async (path) => {
      vi.stubEnv("COMING_SOON_MODE", "true");
      expect(matches(path)).toBe(true);
      const response = await proxy(request(path));
      expect(response.status).toBe(307);
      expect(response.headers.get("location")).toBe("https://gymapra.com/");
    }
  );

  it.each([["/api", "GET"], ["/api/file.jpg", "GET"], ["/app", "POST"], ["/", "POST"]])(
    "blocks %s %s with JSON",
    async (path, method) => {
      vi.stubEnv("COMING_SOON_MODE", "true");
      expect(matches(path)).toBe(true);
      const response = await proxy(request(path, method));
      expect(response.status).toBe(503);
      expect(await response.json()).toHaveProperty("error");
    }
  );

  it.each(["false", undefined])("preserves unauthenticated routing with flag %s", async (value) => {
    vi.stubEnv("COMING_SOON_MODE", value);
    expect((await proxy(request("/"))).headers.get("x-middleware-next")).toBe("1");
    const response = await proxy(request("/app"));
    expect(response.headers.get("location")).toBe("https://gymapra.com/login?redirect=%2Fapp");
  });
});
