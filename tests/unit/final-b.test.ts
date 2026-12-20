import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { DEFAULT_TRIAL_DAYS, resolveTermStatus, type AccountTerms } from "@/lib/auth/trial";

const terms: AccountTerms = {
  as_of: "2026-12-18T00:00:00Z", ends_at: "2027-01-01T00:00:00Z",
  kind: "trial", tier: "starter", is_active: true,
  limits: { branches: null, members: null, staff: null },
};
describe("FINAL-B", () => {
  it("requires real server dates and distinguishes paid, trial and pilot", () => {
    expect(DEFAULT_TRIAL_DAYS).toBe(14);
    expect(resolveTermStatus(terms)).toMatchObject({ isActive: true, isPilot: false, daysRemaining: 14 });
    expect(resolveTermStatus({ ...terms, kind: "pilot", tier: "pro" }).isPilot).toBe(true);
    expect(resolveTermStatus({ ...terms, kind: "paid", tier: "pro" }).badgeText).toBe("Subscription (14d left)");
    expect(resolveTermStatus({ ...terms, as_of: terms.ends_at! }).isActive).toBe(false);
    expect(resolveTermStatus({ ...terms, is_active: false }).isActive).toBe(false);
    for (const ends_at of [null, "", "malformed"]) {
      expect(resolveTermStatus({ ...terms, ends_at })).toMatchObject({ isActive: false, isPilot: false, daysRemaining: 0 });
    }
  });
  it("keeps the incremental migration independent, locked down and unseeded", () => {
    const prefix = "supabase/proposals/final-b/2026121800000";
    const sql = readFileSync(prefix + "3_final_b.sql", "utf8");
    const verify = readFileSync(prefix + "4_final_b_verify_readonly.sql", "utf8");
    expect(sql).toContain("FOR UPDATE OF ac");
    expect(sql).toContain("FOR NO KEY UPDATE OF a");
    expect(sql).toContain("recipient_id=auth.uid()");
    expect(sql).toContain("REVOKE INSERT, UPDATE, DELETE ON public.accounts");
    expect(sql).toContain("public.create_owner_account_v2(");
    expect(sql).not.toMatch(/INSERT INTO public.pilot_grants|PILOT60|UPDATE public.payments|public.manage_membership_v1/i);
    expect(verify).toContain("BEGIN READ ONLY;");
    expect(verify).not.toMatch(/^\s*(UPDATE|INSERT|DELETE|GRANT|REVOKE|DROP|ALTER|CREATE)\b/im);
  });
  it.each([
    ["", "explicit staging approval"],
    ["YES_FINAL_B_STAGING", "Refusing to run against non-staging"],
  ])("aborts unsafe staging execution before creating fixtures (%s)", (gate, reason) => {
    const result = spawnSync(process.execPath, ["tests/integration/final-b-staging.mjs"], {
      env: { NODE_ENV: "test", SystemRoot: process.env.SystemRoot, GYMAPRA_FINAL_B_APPROVED: gate,
        TEST_SUPABASE_URL: "https://not-staging.invalid", CONFIRM_ISOLATED_TEST_PROJECT: "YES_ISOLATED_TEST_DB",
        TEST_SUPABASE_ANON_KEY: "placeholder", TEST_SUPABASE_SERVICE_ROLE_KEY: "placeholder" },
      timeout: 10000, encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(reason);
    expect(result.stdout).toBe("");
  });
});
