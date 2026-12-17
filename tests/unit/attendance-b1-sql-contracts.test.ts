import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const SUPABASE_DIR = path.resolve(process.cwd(), "supabase");
const INSPECT_SQL = path.join(SUPABASE_DIR, "05_inspect_attendance_live_db.sql");
const VERIFY_SQL = path.join(SUPABASE_DIR, "06_verify_attendance_security.sql");
const MIG_02_SQL = path.join(
  SUPABASE_DIR,
  "migrations",
  "20261215000002_attendance_security_and_rpcs.sql"
);
const MIG_03_SQL = path.join(
  SUPABASE_DIR,
  "migrations",
  "20261215000003_profiles_rls_remediation.sql"
);
const MIG_04_SQL = path.join(
  SUPABASE_DIR,
  "migrations",
  "20261215000004_attendance_audit_and_rpc_lockdown.sql"
);

describe("Batch 03-B1 SQL Migration & Security Contracts", () => {
  it("contains all required read-only inspection, verification, and migration scripts", () => {
    for (const file of [INSPECT_SQL, VERIFY_SQL, MIG_02_SQL, MIG_03_SQL, MIG_04_SQL]) {
      expect(fs.existsSync(file), `Missing file ${file}`).toBe(true);
    }
  });

  it("ensures live inspection SQL is strictly read-only and avoids member PII selects", () => {
    const rawSql = fs.readFileSync(INSPECT_SQL, "utf8");
    const sql = rawSql.replace(/--.*$/gm, "");
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE)\b/i);
    expect(sql).not.toMatch(/SELECT[^;]*\b(full_name|phone|email)\b/i);
    expect(sql).not.toMatch(/FROM\s+(public\.)?(members|profiles|gym_users)\b/i);
    expect(sql).toMatch(/pg_stat_user_indexes/i);
    expect(sql).toMatch(/pg_policies/i);
    expect(sql).toMatch(/supabase_migrations\.schema_migrations/i);
  });

  it("enforces SECURITY DEFINER hardening, search_path, and privilege revocation across all RPCs", () => {
    const mig2 = fs.readFileSync(MIG_02_SQL, "utf8");
    const mig3 = fs.readFileSync(MIG_03_SQL, "utf8");

    for (const fnName of [
      "_eval_attendance_membership",
      "record_attendance_checkin_v1",
      "undo_attendance_checkin_v1",
      "member_self_checkin_v1",
      "get_attendance_register_v1",
      "get_attendance_history_v1",
    ]) {
      expect(mig2).toContain(`CREATE OR REPLACE FUNCTION public.${fnName}`);
      expect(mig2).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fnName}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`, "i"));
    }

    // All functions use explicit empty search_path and Asia/Kolkata server time
    expect(mig2).toContain("SET search_path = ''");
    expect(mig2).toContain("Asia/Kolkata");
    expect(mig2).not.toMatch(/\bEXECUTE\s+['"]/i); // No dynamic SQL

    // Private helper is never granted to authenticated
    expect(mig2).not.toMatch(/GRANT EXECUTE ON FUNCTION public\._eval_attendance_membership/i);

    // Profiles remediation uses non-recursive helper with safe search_path and revokes anon
    expect(mig3).toContain("CREATE OR REPLACE FUNCTION public.can_view_profile");
    expect(mig3).toContain("SET search_path = ''");
    expect(mig3).toContain("REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon;");
    expect(mig3).toContain("REVOKE ALL ON FUNCTION public.can_view_profile(uuid) FROM PUBLIC, anon, authenticated;");
  });

  it("preserves NULL legacy override history and covers all required result codes", () => {
    const mig2 = fs.readFileSync(MIG_02_SQL, "utf8");

    // Must not backfill DEFAULT false onto existing rows
    expect(mig2).toContain("ADD COLUMN IF NOT EXISTS is_override boolean,");
    expect(mig2).not.toMatch(/is_override\s+boolean\s+NOT NULL\s+DEFAULT\s+false/i);

    for (const code of [
      "checked_in",
      "already_checked_in",
      "membership_expired",
      "membership_upcoming",
      "membership_frozen",
      "member_inactive",
      "member_suspended",
      "no_membership",
      "override_not_permitted",
      "invalid_override_reason",
      "forbidden",
      "historical_undo_forbidden",
      "undo_not_permitted",
      "ambiguous_member_profile",
    ]) {
      expect(mig2, `Missing result code '${code}'`).toContain(`'${code}'`);
    }
  });
});
