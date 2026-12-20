import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { type SupabaseClient } from "@supabase/supabase-js";
import { recoverFinalB } from "./final-b-cleanup.mjs";
import crypto from "node:crypto";
import { getIsolatedStagingClients } from "../helpers/supabase-test-client";

/**
 * Isolated Hosted Supabase Test Integration Suite for QM-01 + QM-02
 *
 * Fails closed unless explicit isolated staging credentials (qlnixtidydervmkldiyw)
 * and GYMAPRA_HOSTED_TEST_APPROVED=YES_STAGING_HOSTED_TESTS are verified.
 */

describe(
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

    const marker = "final-b-" + crypto.randomUUID();
    const users: string[] = [];

    beforeAll(async () => {
      const clients = getIsolatedStagingClients();
      serviceClient = clients.serviceClient;
      const createAnonSessionClient = clients.createAnonSessionClient;

      console.log("Quick Migration fixture marker", marker);
      const createTestUser = async (tag: string) => {
        const email = `${marker}-qm-${tag}@gymapra-test.local`;
        const password = crypto.randomUUID() + "Aa1!";
        const { data, error } = await serviceClient.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          app_metadata: { final_b_run: marker },
        });
        if (error || !data.user) throw new Error(`Failed creating test user: ${error?.message}`);
        users.push(data.user.id);
        await serviceClient.from("profiles").upsert({ id: data.user.id, full_name: tag }).throwOnError();
        const client = createAnonSessionClient();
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
        .insert({ owner_id: ownerUserId })
        .select("id")
        .single();
      if (acctErr || !acct) throw new Error(acctErr?.message || "Account insert failed");
      accountId = acct.id;

      const { data: gym, error: gymErr } = await serviceClient
        .from("gyms")
        .insert({ account_id: accountId, name: marker })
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
      ]).throwOnError();

      const { data: mappedGu } = await serviceClient
        .from("gym_users")
        .select("id")
        .eq("gym_id", gymId)
        .eq("user_id", mappedManagerUserId)
        .single().throwOnError();
      await serviceClient.from("user_branch_access")
        .insert({ gym_user_id: mappedGu.id, branch_id: branchAId }).throwOnError();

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
    }, 120_000);

    afterAll(async () => {
      if (!serviceClient) return;
      const result = await recoverFinalB(serviceClient, marker, { apply: true, approval: marker, expectedUsers: users });
      expect(result).toMatchObject({ verifiedEmpty: true });
    }, 120_000);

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
      expect(staffCall.error?.code).toBe("42501");

      const unmappedCall = await unmappedManagerClient.rpc("quick_import_members_v1", {
        p_gym_id: gymId,
        p_branch_id: branchAId,
        p_rows: sampleRow,
      });
      expect(unmappedCall.error?.code).toBe("42501");

      const crossBranchCall = await mappedManagerClient.rpc("quick_import_members_v1", {
        p_gym_id: gymId,
        p_branch_id: branchBId,
        p_rows: sampleRow,
      });
      expect(crossBranchCall.error?.code).toBe("42501");
      const { data } = await serviceClient.from("members").select("id").eq("gym_id", gymId)
        .eq("phone", sampleRow[0].phone).throwOnError();
      expect(data).toEqual([]);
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
      const ids = first.data.map((r: { member_id: string }) => r.member_id);
      const { data: contracts } = await serviceClient.from("memberships")
        .select("member_id,plan_id,is_imported,agreed_fee,opening_paid_amount,opening_due_amount")
        .in("member_id", ids).throwOnError();
      expect(contracts).toHaveLength(2);
      expect(contracts).toEqual(expect.arrayContaining([
        { member_id: ids[0], plan_id: planAId, is_imported: true, agreed_fee: 1500,
          opening_paid_amount: 1000, opening_due_amount: 500 },
        { member_id: ids[1], plan_id: planAId, is_imported: true, agreed_fee: null,
          opening_paid_amount: null, opening_due_amount: null },
      ]));

      // Idempotent retry returns already_imported
      const retry = await ownerClient.rpc("quick_import_members_v1", {
        p_gym_id: gymId,
        p_branch_id: branchAId,
        p_rows: rows,
      });
      expect(retry.error).toBeNull();
      expect(retry.data.map((r: { member_id: string }) => r.member_id)).toEqual(ids);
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

      if (enrollRes.data.success) {
        expect(importRes.data[0]).toMatchObject({ status: "skipped", reason: "Possible duplicate in gym; review manually" });
      } else {
        expect(enrollRes.data.code).toBe("DUPLICATE_PHONE");
        expect(importRes.data[0].status).toBe("imported");
      }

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

    it("persists one payment for two concurrent collections using the same key", async () => {
      const { data: enrolled } = await ownerClient.rpc("quick_enroll_member_v1", {
        p_gym_id: gymId, p_branch_id: branchAId, p_full_name: "Payment retry",
        p_phone: "9876501777", p_plan_id: planAId,
      }).throwOnError();
      expect(enrolled.success).toBe(true);
      const key = crypto.randomUUID();
      const direct = await ownerClient.from("payments").insert({
        gym_id: gymId, branch_id: branchAId, member_id: enrolled.member_id,
        membership_id: enrolled.membership_id, amount: 500, payment_method: "cash",
        payment_status: "paid", idempotency_key: key,
      });
      expect(direct.error?.code).toBe("42501");
      const before = await serviceClient.from("payments").select("id")
        .eq("membership_id", enrolled.membership_id).throwOnError();
      expect(before.data).toEqual([]);
      const collect = () => ownerClient.rpc("record_payment_v1", {
        p_gym_id: gymId, p_branch_id: branchAId, p_member_id: enrolled.member_id,
        p_membership_id: enrolled.membership_id, p_amount: 500, p_idempotency_key: key,
      }).throwOnError();
      const results = await Promise.all([collect(), collect()]);
      expect(results.map(r => r.data.is_duplicate).sort()).toEqual([false, true]);
      expect(results[0].data.payment_id).toBe(results[1].data.payment_id);
      // Independently exercise the underlying unique constraint using the fixture's
      // existing key. Only the preceding authenticated RPCs may collect money.
      const collision = await serviceClient.from("payments").insert({
        gym_id: gymId, branch_id: branchAId, member_id: enrolled.member_id,
        membership_id: enrolled.membership_id, amount: 500, payment_method: "cash",
        payment_status: "paid", status: "paid", created_by: ownerUserId, idempotency_key: key,
      });
      expect(collision.error?.code).toBe("23505");
      const { data } = await serviceClient.from("payments").select("id,amount,idempotency_key")
        .eq("membership_id", enrolled.membership_id).throwOnError();
      expect(data).toEqual([{ id: results[0].data.payment_id, amount: 500, idempotency_key: key }]);
    });
  }
);
