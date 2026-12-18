import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({
    get: () => undefined,
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  getCachedUser: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/lib/auth/redirect", () => ({
  resolvePostLoginRedirect: vi.fn(),
}));

import HomePage, { metadata } from "@/app/page";

describe("Module 01 Batch 01-B — Landing Page Production Integration", () => {
  it("exports canonical gymapra.com SEO metadata", () => {
    expect(metadata.alternates?.canonical).toBe("https://gymapra.com");
    expect(String(metadata.title)).toContain("GymApra");
  });

  it("renders GymApra hero, isolated 4-tab sample workspace, assisted migration, pricing, roadmap, FAQ, growth services, and valid links without fake legal routes", async () => {
    const element = await HomePage();
    const html = renderToStaticMarkup(element);

    expect(html).toContain("Run your gym.");
    expect(html).toContain("From anywhere.");
    expect(html).toContain("Start free trial");
    expect(html).toContain("Explore live demo");
    expect(html).toContain('href="/signup"');
    expect(html).toContain('href="/login"');

    // Interactive product tour (sample data only)
    expect(html).toContain("Sample data");
    expect(html).toContain("IronCore Fitness");
    expect(html).toContain("Dashboard");
    expect(html).toContain("Members");
    expect(html).toContain("Follow-ups");
    expect(html).toContain("Attendance");

    // Quick Migration, Pricing, Roadmap, FAQ, Growth Services
    expect(html).toContain("QUICK MIGRATION");
    expect(html).toContain("Get migration help");
    expect(html).toContain("Starter");
    expect(html).toContain("₹999");
    expect(html).toContain("Pro");
    expect(html).toContain("Contact us for pricing");
    expect(html).not.toContain("₹1,999");
    expect(html).toContain("Proposed monthly plans for review");
    expect(html).toContain("Coming soon");
    expect(html).toContain("Can you help move my existing records?");
    expect(html).toContain("Meta Ads Management");
    expect(html).toContain("Custom Gym Websites");
    expect(html).toContain("Social Media Management");
    expect(html).toContain("Quote your budget");
    expect(html).toContain("meta-ads-management.webp");
    expect(html).toContain("custom-gym-websites.webp");
    expect(html).toContain("social-media-management.webp");
    expect(html).not.toContain("Digital Launch Pack");
    expect(html).not.toContain("Growth Pro Combo");
    expect(html).not.toContain("Complete Growth Suite");

    // JSON-LD & absence of broken placeholder routes or glassmorphism
    expect(html).toContain("application/ld+json");
    expect(html).toContain("SoftwareApplication");
    expect(html).not.toContain('href="/privacy"');
    expect(html).not.toContain('href="/terms"');
    expect(html).not.toContain("backdrop-blur");
  });
});
