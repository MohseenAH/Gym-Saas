import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import crypto from "node:crypto";

/**
 * Isolated Hosted Supabase Test Integration Suite for QM-01 + QM-02
 *
 * Strictly skips unless explicit isolated test project credentials are provided.
 * Refuses to execute against the production Supabase ref (isuuitopdcplbmsbboel).
 *
 * Run against an isolated Supabase test project (with 01, 02, and QM-02 SQL applied):
 *   TEST_SUPABASE_URL="https://<your-test-ref>.supabase.co" \
 *   TEST_SUPABASE_ANON_KEY="..." \
 *   TEST_SUPABASE_SERVICE_ROLE_KEY="..." \
 *   npx vitest run tests/integration/quick-migration.isolated.test.ts
 */

const TEST_URL = process.env.TEST_SUPABASE_URL || "";
const TEST_ANON_KEY = process.env.TEST_SUPABASE_ANON_KEY || "";
const TEST_SERVICE_KEY = process.env.TEST_SUPABASE_SERVICE_ROLE_KEY || "";
const PRODUCTION_REF = "isuuitopdcplbmsbboel";

const hasIsolatedCredentials = Boolean(TEST_URL && TEST_ANON_KEY && TEST_SERVICE_KEY);

describe.skipIf(!hasIsolatedCredentials)(
  "QM-01 & QM-02 Authenticated Database Integration (Isolated Test DB)",
  () => {
    let serviceClient: SupabaseClient;
    let ownerClient: SupabaseClient;
    let staffClient: SupabaseClient;
    let mappedManagerClient: SupabaseClient;
    let unmappedManagerClient: SupabaseClient;

    let accountId: string;
    let gymId: string;
    let branchAId: string;
    let branchBId: string;
    let planAId: string;
    let ownerUserId: string;
    let staffUserId: string;
    let mappedManagerUserId: string;
    let unmappedManagerUserId: string;

    beforeAll(async () => {
      if (TEST_URL.includes(PRODUCTION_REF)) {
        throw new Error(
          `Refusing to run isolated integration tests against production project (${PRODUCTION_REF}).`
        );
      }

      serviceClient = createClient(TEST_URL, TEST_SERVICE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const suffix = crypto.randomBytes(4).toString("hex");
      const createTestUser = async (tag: string) => {
        const email = `qm-${tag}-${suffix}@gymapra-test.local`;
        const password = `TestPass!${suffix}99`;
        const { data, error } = await serviceClient.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
        });
        if (error || !data.user) throw new Error(`Failed creating test user: ${error?.message}`);
        const client = createClient(TEST_URL, TEST_ANON_KEY, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const signIn = await client.auth.signInWithPassword({ email, password });
        if (signIn.error) throw new Error(`Failed sign-in ${tag}: ${signIn.error.message}`);
        return { userId: data.user.id, client };
      };

      const owner = await createTestUser("owner");
      const staff = await createTestUser("staff");
      const mappedMgr = await createTestUser("mapped-mgr");
      const unmappedMgr = await createTestUser("unmapped-mgr");
      ownerUserId = owner.userId;
      ownerClient = owner.client;
      staffUserId = staff.userId;
      staffClient = staff.client;
      mappedManagerUserId = mappedMgr.userId;
      mappedManagerClient = mappedMgr.client;
      unmappedManagerUserId = unmappedMgr.userId;
      unmappedManagerClient = unmappedMgr.client;

      const { data: acct, error: acctErr } = await serviceClient
        .from("accounts")
        .insert({ name: `QM Test Account ${suffix}`, owner_id: ownerUserId })
        .select("id")
        .single();
      if (acctErr || !acct) throw new Error(acctErr?.message || "Account insert failed");
      accountId = acct.id;

      const { data: gym, error: gymErr } = await serviceClient
        .from("gyms")
        .insert({ account_id: accountId, name: `QM Gym ${suffix}` })
        .select("id")
        .single();
      if (gymErr || !gym) throw new Error(gymErr?.message || "Gym insert failed");
      gymId = gym.id;

      const { data: branches, error: brErr } = await serviceClient
        .from("branches")
        .insert([
          { gym_id: gymId, name: "Branch A", is_active: true },
          { gym_id: gymId, name: "Branch B", is_active: true },
        ])
        .select("id, name");
      if (brErr || !branches || branches.length < 2) {
        throw new Error(brErr?.message || "Branches insert failed");
      }
      branchAId = branches.find((b) => b.name === "Branch A")!.id;
      branchBId = branches.find((b) => b.name === "Branch B")!.id;

      await serviceClient.from("gym_users").insert([
        { gym_id: gymId, user_id: ownerUserId, role: "owner", status: "active" },
        { gym_id: gymId, user_id: staffUserId, role: "staff", status: "active" },
        { gym_id: gymId, user_id: mappedManagerUserId, role: "manager", status: "active" },
        { gym_id: gymId, user_id: unmappedManagerUserId, role: "manager", status: "active" },
      ]);

      const { data: mappedGu } = await serviceClient
        .from("gym_users")
        .select("id")
        .eq("gym_id", gymId)
        .eq("user_id", mappedManagerUserId)
        .single();
      if (mappedGu) {
        await serviceClient
          .from("user_branch_access")
          .insert({ gym_user_id: mappedGu.id, branch_id: branchAId });
      }

      const { data: plan, error: planErr } = await serviceClient
        .from("membership_plans")
        .insert({
          branch_id: branchAId,
          name: "Monthly Standard",
          price: 1500,
          duration_days: 30,
          is_active: true,
        })
        .select("id")
        .single();
      if (planErr || !plan) throw new Error(planErr?.message || "Plan insert failed");
      planAId = plan.id;
    });

    afterAll(async () => {
      if (!serviceClient) return;
      if (gymId) {
        await serviceClient.from("attendance").delete().eq("gym_id", gymId);
        await serviceClient.from("invitations").delete().eq("gym_id", gymId);
        await serviceClient.from("payments").delete().eq("gym_id", gymId);
        await serviceClient.from("memberships").delete().eq("gym_id", gymId);
        await serviceClient.from("members").delete().eq("gym_id", gymId);
        await serviceClient.from("membership_plans").delete().eq("branch_id", branchAId);
        await serviceClient.from("gym_users").delete().eq("gym_id", gymId);
        await serviceClient.from("branches").delete().eq("gym_id", gymId);
        await serviceClient.from("gyms").delete().eq("id", gymId);
      }
      if (accountId) {
        await serviceClient.from("accounts").delete().eq("id", accountId);
      }
      for (const uid of [ownerUserId, staffUserId, mappedManagerUserId, unmappedManagerUserId]) {
        if (uid) await serviceClient.auth.admin.deleteUser(uid);
      }
    });

    it("denies staff, unmapped manager, and cross-branch manager calls to quick_import_members_v1", async () => {
      const sampleRow = [
        {
          row_id: crypto.randomUUID(),
          full_name: "Denied Test",
          phone: "9876500001",
          plan_id: planAId,
          start_date: "2026-11-01",
          end_date: "2026-11-30",
        },
      ];

      const staffCall = await staffClient.rpc("quick_import_members_v1", {
        p_gym_id: gymId,
        p_branch_id: branchAId,
        p_rows: sampleRow,
      });
      expect(staffCall.error).toBeTruthy();

      const unmappedCall = await unmappedManagerClient.rpc("quick_import_members_v1", {
        p_gym_id: gymId,
        p_branch_id: branchAId,
        p_rows: sampleRow,
      });
      expect(unmappedCall.error).toBeTruthy();

      const crossBranchCall = await mappedManagerClient.rpc("quick_import_members_v1", {
        p_gym_id: gymId,
        p_branch_id: branchBId,
        p_rows: sampleRow,
      });
      expect(crossBranchCall.error).toBeTruthy();
    });

    it("imports atomic members+memberships via RPC without creating fake payments and supports idempotent retry", async () => {
      const row1Id = crypto.randomUUID();
      const row2Id = crypto.randomUUID();
      const rows = [
        {
          row_id: row1Id,
          full_name: "Isolated Expired Member",
          phone: "9876501001",
          joining_date: "2025-12-01",
          plan_id: planAId,
          start_date: "2026-01-01",
          end_date: "2026-01-30",
          agreed_fee: "1500",
          opening_paid_amount: "1000",
          opening_due_amount: "500",
        },
        {
          row_id: row2Id,
          full_name: "Isolated Future Member",
          phone: "9876501002",
          plan_id: planAId,
          start_date: "2099-01-01",
          end_date: "2099-01-30",
          agreed_fee: null,
          opening_paid_amount: null,
          opening_due_amount: null,
        },
      ];

      const first = await ownerClient.rpc("quick_import_members_v1", {
        p_gym_id: gymId,
        p_branch_id: branchAId,
        p_rows: rows,
      });
      expect(first.error).toBeNull();
      expect(Array.isArray(first.data)).toBe(true);
      expect(first.data.map((r: { status: string }) => r.status)).toEqual([
        "imported",
        "imported",
      ]);

      // Zero historical payment rows generated
      const { count: paymentCount } = await serviceClient
        .from("payments")
        .select("id", { count: "exact", head: true })
        .eq("gym_id", gymId);
      expect(paymentCount).toBe(0);

      // Idempotent retry returns already_imported
      const retry = await ownerClient.rpc("quick_import_members_v1", {
        p_gym_id: gymId,
        p_branch_id: branchAId,
        p_rows: rows,
      });
      expect(retry.error).toBeNull();
      expect(retry.data.map((r: { status: string }) => r.status)).toEqual([
        "already_imported",
        "already_imported",
      ]);
    });

    it("serializes concurrent quick_enroll_member_v1 and quick_import_members_v1 cleanly and supports shared family phone opt-in", async () => {
      const sharedPhone = "9876598877";
      const importRowId = crypto.randomUUID();

      const [enrollRes, importRes] = await Promise.all([
        ownerClient.rpc("quick_enroll_member_v1", {
          p_gym_id: gymId,
          p_branch_id: branchAId,
          p_full_name: "Concurrent Manual User",
          p_phone: sharedPhone,
          p_plan_id: planAId,
          p_start_date: "2026-12-14",
          p_discount: 0,
          p_amount_paid: 1500,
          p_payment_method: "upi",
          p_allow_duplicate_phone: false,
          p_payment_idempotency_key: `enroll-conc-${crypto.randomUUID()}`,
        }),
        ownerClient.rpc("quick_import_members_v1", {
          p_gym_id: gymId,
          p_branch_id: branchAId,
          p_rows: [
            {
              row_id: importRowId,
              full_name: "Concurrent Import User",
              phone: sharedPhone,
              plan_id: planAId,
              start_date: "2026-12-14",
              end_date: "2027-01-12",
            },
          ],
        }),
      ]);

      // Exactly one wins and inserts the phone; the loser sees the committed row cleanly
      const { data: rowsWithPhone } = await serviceClient
        .from("members")
        .select("id")
        .eq("gym_id", gymId)
        .eq("phone", sharedPhone);
      expect(rowsWithPhone).toHaveLength(1);
      expect(enrollRes.error).toBeNull();
      expect(importRes.error).toBeNull();

      // Legitimate shared family phone number allowed explicitly
      const familyRes = await ownerClient.rpc("quick_enroll_member_v1", {
        p_gym_id: gymId,
        p_branch_id: branchAId,
        p_full_name: "Family Member Shared Phone",
        p_phone: sharedPhone,
        p_allow_duplicate_phone: true,
      });
      expect(familyRes.error).toBeNull();
      expect(familyRes.data.success).toBe(true);
    });

    it("enforces database-level payments_gym_idempotency_idx unique index across concurrent payment writes", async () => {
      const { data: mem } = await serviceClient
        .from("members")
        .select("id")
        .eq("gym_id", gymId)
        .limit(1)
        .single();
      expect(mem).toBeTruthy();

      const idemKey = `pay-conc-${crypto.randomUUID()}`;
      const [r1, r2] = await Promise.all([
        ownerClient.from("payments").insert({
          gym_id: gymId,
          branch_id: branchAId,
          member_id: mem!.id,
          amount: 500,
          payment_method: "cash",
          payment_status: "paid",
          payment_date: "2026-12-14",
          idempotency_key: idemKey,
        }),
        ownerClient.from("payments").insert({
          gym_id: gymId,
          branch_id: branchAId,
          member_id: mem!.id,
          amount: 500,
          payment_method: "cash",
          payment_status: "paid",
          payment_date: "2026-12-14",
          idempotency_key: idemKey,
        }),
      ]);

      const successes = [r1, r2].filter((r) => !r.error);
      const uniqueConflicts = [r1, r2].filter((r) => r.error?.code === "23505");
      expect(successes).toHaveLength(1);
      expect(uniqueConflicts).toHaveLength(1);
    });
  }
);
