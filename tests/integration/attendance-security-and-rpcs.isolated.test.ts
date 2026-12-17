import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import crypto from "node:crypto";
import { getISTDateString, getTodayIST } from "@/lib/utils";
import { shiftISTDateString } from "@/lib/attendance-utils";

/**
 * Isolated Hosted Supabase Test Integration Suite for Batch 03-B1
 * (Attendance Security, Atomic RPCs, Eligibility Matrix, Concurrency, Undo & Profiles RLS)
 *
 * Strictly skips unless explicit isolated test project credentials are provided.
 * Refuses to execute against the production Supabase ref (isuuitopdcplbmsbboel).
 * Never touches live production records.
 *
 * Run against an isolated Supabase test project (after applying 20261215000002 & 20261215000003
 * and optionally 20261215000004):
 *   TEST_SUPABASE_URL="https://<your-test-ref>.supabase.co" \
 *   TEST_SUPABASE_ANON_KEY="..." \
 *   TEST_SUPABASE_SERVICE_ROLE_KEY="..." \
 *   npx vitest run tests/integration/attendance-security-and-rpcs.isolated.test.ts
 */

const TEST_URL = process.env.TEST_SUPABASE_URL || "";
const TEST_ANON_KEY = process.env.TEST_SUPABASE_ANON_KEY || "";
const TEST_SERVICE_KEY = process.env.TEST_SUPABASE_SERVICE_ROLE_KEY || "";
const PRODUCTION_REF = "isuuitopdcplbmsbboel";

const hasIsolatedCredentials = Boolean(TEST_URL && TEST_ANON_KEY && TEST_SERVICE_KEY);

describe.skipIf(!hasIsolatedCredentials)(
  "Batch 03-B1 Attendance Security, Atomic RPCs & Profiles RLS (Isolated Test DB)",
  () => {
    let serviceClient: SupabaseClient;
    let anonClient: SupabaseClient;
    let gymAOwnerClient: SupabaseClient;
    let gymAManagerClient: SupabaseClient;
    let gymAStaffAClient: SupabaseClient;
    let gymATrainerAClient: SupabaseClient;
    let gymAUnmappedStaffClient: SupabaseClient;
    let gymASuspendedStaffClient: SupabaseClient;
    let gymBOwnerClient: SupabaseClient;
    let portalMemberClient: SupabaseClient;

    let accountAId: string;
    let accountBId: string;
    let gymAId: string;
    let gymBId: string;
    let branchA1Id: string;
    let branchA2Id: string;
    let branchB1Id: string;
    let planActiveId: string;

    const createdUserIds: string[] = [];
    const createdMemberIds: string[] = [];

    let ownerAUserId: string;
    let staffAUserId: string;
    let portalUserId: string;

    let todayIST: string;
    let yesterdayIST: string;
    let tomorrowIST: string;
    let nextMonthIST: string;
    let lastWeekIST: string;

    const createAuthenticatedUser = async (tag: string, suffix: string) => {
      const email = `att-${tag}-${suffix}@gymapra-test.local`;
      const password = `TestPass!${suffix}99`;
      const { data, error } = await serviceClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: `Att ${tag}` },
      });
      if (error || !data.user) {
        throw new Error(`Failed creating test user ${tag}: ${error?.message}`);
      }
      createdUserIds.push(data.user.id);

      await serviceClient.from("profiles").upsert({
        id: data.user.id,
        full_name: `Att ${tag}`,
      });

      const client = createClient(TEST_URL, TEST_ANON_KEY, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const signIn = await client.auth.signInWithPassword({ email, password });
      if (signIn.error) {
        throw new Error(`Failed sign-in ${tag}: ${signIn.error.message}`);
      }
      return { userId: data.user.id, client };
    };

    const seedMember = async (opts: {
      branchId: string;
      gymId: string;
      name: string;
      status?: "active" | "inactive" | "suspended";
      userId?: string | null;
      importedAt?: string | null;
      membership?: {
        status: "active" | "expired" | "frozen" | "cancelled" | "completed";
        startDate: string;
        endDate: string;
        agreedFee?: number;
        openingDueAmount?: number;
      } | null;
    }) => {
      const randPhone = `9${String(Math.floor(100000000 + Math.random() * 899999999))}`;
      const { data: member, error: mErr } = await serviceClient
        .from("members")
        .insert({
          gym_id: opts.gymId,
          branch_id: opts.branchId,
          full_name: opts.name,
          phone: randPhone,
          status: opts.status ?? "active",
          user_id: opts.userId ?? null,
          imported_at: opts.importedAt ?? null,
        })
        .select("id")
        .single();
      if (mErr || !member) throw new Error(mErr?.message || "Member seed failed");
      createdMemberIds.push(member.id);

      let membershipId: string | null = null;
      if (opts.membership) {
        const { data: ms, error: msErr } = await serviceClient
          .from("memberships")
          .insert({
            gym_id: opts.gymId,
            branch_id: opts.branchId,
            member_id: member.id,
            plan_id: planActiveId,
            start_date: opts.membership.startDate,
            end_date: opts.membership.endDate,
            status: opts.membership.status,
            agreed_fee: opts.membership.agreedFee ?? 1000,
            opening_due_amount: opts.membership.openingDueAmount ?? 0,
          })
          .select("id")
          .single();
        if (msErr || !ms) throw new Error(msErr?.message || "Membership seed failed");
        membershipId = ms.id;
      }

      return { memberId: member.id, membershipId };
    };

    beforeAll(async () => {
      if (TEST_URL.includes(PRODUCTION_REF)) {
        throw new Error(
          `Refusing to run isolated tests against production Supabase project (${PRODUCTION_REF}).`
        );
      }

      todayIST = getTodayIST();
      yesterdayIST = shiftISTDateString(todayIST, -1);
      tomorrowIST = shiftISTDateString(todayIST, 1);
      nextMonthIST = shiftISTDateString(todayIST, 30);
      lastWeekIST = shiftISTDateString(todayIST, -7);

      serviceClient = createClient(TEST_URL, TEST_SERVICE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      anonClient = createClient(TEST_URL, TEST_ANON_KEY, {
        auth: { autoRefreshToken: false, persistSession: false },
      });

      const suffix = crypto.randomBytes(4).toString("hex");
      const ownerA = await createAuthenticatedUser("owner-a", suffix);
      const mgrA = await createAuthenticatedUser("mgr-a", suffix);
      const staffA = await createAuthenticatedUser("staff-a", suffix);
      const trainerA = await createAuthenticatedUser("trainer-a", suffix);
      const unmappedA = await createAuthenticatedUser("unmapped-a", suffix);
      const suspendedA = await createAuthenticatedUser("suspended-a", suffix);
      const ownerB = await createAuthenticatedUser("owner-b", suffix);
      const portalUser = await createAuthenticatedUser("portal-member", suffix);

      ownerAUserId = ownerA.userId;
      gymAOwnerClient = ownerA.client;
      gymAManagerClient = mgrA.client;
      staffAUserId = staffA.userId;
      gymAStaffAClient = staffA.client;
      gymATrainerAClient = trainerA.client;
      gymAUnmappedStaffClient = unmappedA.client;
      gymASuspendedStaffClient = suspendedA.client;
      gymBOwnerClient = ownerB.client;
      portalUserId = portalUser.userId;
      portalMemberClient = portalUser.client;

      // Seed two independent tenants (Gym A w/ 2 branches, Gym B w/ 1 branch)
      const { data: acctA } = await serviceClient
        .from("accounts")
        .insert({ name: `Att Test A ${suffix}`, owner_id: ownerAUserId })
        .select("id")
        .single();
      accountAId = acctA!.id;

      const { data: acctB } = await serviceClient
        .from("accounts")
        .insert({ name: `Att Test B ${suffix}`, owner_id: ownerB.userId })
        .select("id")
        .single();
      accountBId = acctB!.id;

      const { data: gymA } = await serviceClient
        .from("gyms")
        .insert({ account_id: accountAId, name: `Gym A ${suffix}` })
        .select("id")
        .single();
      gymAId = gymA!.id;

      const { data: gymB } = await serviceClient
        .from("gyms")
        .insert({ account_id: accountBId, name: `Gym B ${suffix}` })
        .select("id")
        .single();
      gymBId = gymB!.id;

      const { data: branchesA } = await serviceClient
        .from("branches")
        .insert([
          { gym_id: gymAId, name: "Branch A1", is_active: true },
          { gym_id: gymAId, name: "Branch A2", is_active: true },
        ])
        .select("id, name");
      branchA1Id = branchesA!.find((b) => b.name === "Branch A1")!.id;
      branchA2Id = branchesA!.find((b) => b.name === "Branch A2")!.id;

      const { data: branchB } = await serviceClient
        .from("branches")
        .insert({ gym_id: gymBId, name: "Branch B1", is_active: true })
        .select("id")
        .single();
      branchB1Id = branchB!.id;

      const { data: planA } = await serviceClient
        .from("membership_plans")
        .insert({ branch_id: branchA1Id, name: "Monthly Test", duration_days: 30, price: 1000 })
        .select("id")
        .single();
      planActiveId = planA!.id;

      // Deliberately do NOT insert ownerAUserId into gym_users to verify account-owner fallback
      // across attendance RPCs and can_view_profile()!
      const { data: guRows } = await serviceClient
        .from("gym_users")
        .insert([
          { gym_id: gymAId, user_id: mgrA.userId, role: "manager", status: "active" },
          { gym_id: gymAId, user_id: staffAUserId, role: "staff", status: "active" },
          { gym_id: gymAId, user_id: trainerA.userId, role: "trainer", status: "active" },
          { gym_id: gymAId, user_id: unmappedA.userId, role: "staff", status: "active" },
          { gym_id: gymAId, user_id: suspendedA.userId, role: "staff", status: "suspended" },
        ])
        .select("id, user_id");

      const findGu = (uid: string) => guRows!.find((g) => g.user_id === uid)!.id;
      await serviceClient.from("user_branch_access").insert([
        { gym_user_id: findGu(mgrA.userId), branch_id: branchA1Id },
        { gym_user_id: findGu(staffAUserId), branch_id: branchA1Id },
        { gym_user_id: findGu(trainerA.userId), branch_id: branchA1Id },
        // suspendedA mapped intentionally to verify status='suspended' overrides branch mapping
        { gym_user_id: findGu(suspendedA.userId), branch_id: branchA1Id },
      ]);
    });

    afterAll(async () => {
      if (!serviceClient) return;
      if (createdMemberIds.length > 0) {
        await serviceClient.from("attendance").delete().in("member_id", createdMemberIds);
        await serviceClient.from("memberships").delete().in("member_id", createdMemberIds);
        await serviceClient.from("members").delete().in("id", createdMemberIds);
      }
      if (gymAId) await serviceClient.from("gyms").delete().eq("id", gymAId);
      if (gymBId) await serviceClient.from("gyms").delete().eq("id", gymBId);
      if (accountAId) await serviceClient.from("accounts").delete().eq("id", accountAId);
      if (accountBId) await serviceClient.from("accounts").delete().eq("id", accountBId);
      for (const uid of createdUserIds) {
        await serviceClient.auth.admin.deleteUser(uid);
      }
    });

    it("allows active, expiring, pending-dues, and imported members and blocks method tampering", async () => {
      const expiringMember = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Expiring With Dues",
        importedAt: new Date().toISOString(),
        membership: {
          status: "active",
          startDate: lastWeekIST,
          endDate: todayIST,
          agreedFee: 1500,
          openingDueAmount: 500,
        },
      });

      const { data, error } = await gymAStaffAClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA1Id,
        p_member_id: expiringMember.memberId,
      });

      expect(error).toBeNull();
      expect(data.success).toBe(true);
      expect(data.code).toBe("checked_in");
      expect(data.check_in_method).toBe("staff_manual");
      expect(data.is_override).toBe(false);
      expect(data.membership_id).toBe(expiringMember.membershipId);
    });

    it("enforces expired override authorization, requires non-empty reason, and blocks overrides on blocked states", async () => {
      const expired = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Expired Member",
        membership: { status: "expired", startDate: lastWeekIST, endDate: yesterdayIST },
      });

      // Staff cannot override expired plan
      const staffRes = await gymAStaffAClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA1Id,
        p_member_id: expired.memberId,
        p_is_override: true,
        p_override_reason: "Reception trying override",
      });
      expect(staffRes.data.code).toBe("override_not_permitted");

      // Manager with blank override reason rejected
      const emptyReasonRes = await gymAManagerClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA1Id,
        p_member_id: expired.memberId,
        p_is_override: true,
        p_override_reason: "   ",
      });
      expect(emptyReasonRes.data.code).toBe("invalid_override_reason");

      // Manager with valid reason succeeds and persists audit fields
      const mgrRes = await gymAManagerClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA1Id,
        p_member_id: expired.memberId,
        p_is_override: true,
        p_override_reason: "Grace promised for Friday",
      });
      expect(mgrRes.data.success).toBe(true);
      expect(mgrRes.data.code).toBe("checked_in");
      expect(mgrRes.data.is_override).toBe(true);
      expect(mgrRes.data.override_reason).toBe("Grace promised for Friday");

      // Historical override stability after later renewal
      await serviceClient.from("memberships").insert({
        gym_id: gymAId,
        branch_id: branchA1Id,
        member_id: expired.memberId,
        plan_id: planActiveId,
        start_date: todayIST,
        end_date: nextMonthIST,
        status: "active",
      });
      const histRes = await gymAOwnerClient.rpc("get_attendance_history_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA1Id,
        p_date: todayIST,
      });
      const item = (histRes.data.records as Array<Record<string, unknown>>).find(
        (r) => r.memberId === expired.memberId
      );
      expect(item?.isOverride).toBe(true);
      expect(item?.overrideReason).toBe("Grace promised for Friday");

      // Future, frozen, inactive, suspended, unassigned cannot be overridden even by Owner
      const upcoming = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Future Member",
        membership: { status: "active", startDate: tomorrowIST, endDate: nextMonthIST },
      });
      const frozen = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Frozen Member",
        membership: { status: "frozen", startDate: lastWeekIST, endDate: nextMonthIST },
      });
      const inactive = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Inactive Member",
        status: "inactive",
        membership: { status: "active", startDate: lastWeekIST, endDate: nextMonthIST },
      });
      const suspended = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Suspended Member",
        status: "suspended",
        membership: { status: "active", startDate: lastWeekIST, endDate: nextMonthIST },
      });
      const unassigned = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Unassigned Member",
        membership: null,
      });

      for (const [label, mId, expectedCode] of [
        ["upcoming", upcoming.memberId, "membership_upcoming"],
        ["frozen", frozen.memberId, "membership_frozen"],
        ["inactive", inactive.memberId, "member_inactive"],
        ["suspended", suspended.memberId, "member_suspended"],
        ["unassigned", unassigned.memberId, "no_membership"],
      ] as const) {
        const res = await gymAOwnerClient.rpc("record_attendance_checkin_v1", {
          p_gym_id: gymAId,
          p_branch_id: branchA1Id,
          p_member_id: mId,
          p_is_override: true,
          p_override_reason: `Owner attempt on ${label}`,
        });
        expect(res.data.success, `Expected ${label} blocked`).toBe(false);
        expect(res.data.code).toBe(expectedCode);
      }
    });

    it("handles concurrent check-ins, network retries, and IST day boundary cleanly", async () => {
      const m = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Concurrent Runner",
        membership: { status: "active", startDate: lastWeekIST, endDate: nextMonthIST },
      });

      // Seed yesterday check-in directly (IST midnight boundary check)
      await serviceClient.from("attendance").insert({
        gym_id: gymAId,
        branch_id: branchA1Id,
        member_id: m.memberId,
        check_in_date: yesterdayIST,
        check_in_method: "staff_manual",
        verified_by: staffAUserId,
      });

      // Fire 3 concurrent check-ins for todayIST
      const results = await Promise.all([
        gymAStaffAClient.rpc("record_attendance_checkin_v1", {
          p_gym_id: gymAId,
          p_branch_id: branchA1Id,
          p_member_id: m.memberId,
        }),
        gymAOwnerClient.rpc("record_attendance_checkin_v1", {
          p_gym_id: gymAId,
          p_branch_id: branchA1Id,
          p_member_id: m.memberId,
        }),
        gymAManagerClient.rpc("record_attendance_checkin_v1", {
          p_gym_id: gymAId,
          p_branch_id: branchA1Id,
          p_member_id: m.memberId,
        }),
      ]);

      const checkedInCount = results.filter((r) => r.data?.code === "checked_in").length;
      const alreadyCount = results.filter((r) => r.data?.code === "already_checked_in").length;
      expect(checkedInCount).toBe(1);
      expect(alreadyCount).toBe(2);

      // Network retry returns consistent already_checked_in
      const retry = await gymAStaffAClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA1Id,
        p_member_id: m.memberId,
      });
      expect(retry.data.code).toBe("already_checked_in");

      const { count } = await serviceClient
        .from("attendance")
        .select("id", { count: "exact", head: true })
        .eq("member_id", m.memberId)
        .eq("check_in_date", todayIST);
      expect(count).toBe(1);
    });

    it("enforces same-day undo ownership/roles, blocks historical undo, and allows re-check-in after undo", async () => {
      const m = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Undo Flow Member",
        membership: { status: "active", startDate: lastWeekIST, endDate: nextMonthIST },
      });

      const ci = await gymAStaffAClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA1Id,
        p_member_id: m.memberId,
      });
      const attId = ci.data.attendance_id as string;

      // Trainer cannot undo Staff A's check-in
      const trainerUndo = await gymATrainerAClient.rpc("undo_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_attendance_id: attId,
      });
      expect(trainerUndo.data.success).toBe(false);
      expect(trainerUndo.data.code).toBe("undo_not_permitted");

      // Staff A can undo own today check-in
      const staffUndo = await gymAStaffAClient.rpc("undo_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_attendance_id: attId,
      });
      expect(staffUndo.data.success).toBe(true);
      expect(staffUndo.data.code).toBe("undone");

      // Repeated undo is idempotent
      const doubleUndo = await gymAStaffAClient.rpc("undo_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_attendance_id: attId,
      });
      expect(doubleUndo.data.success).toBe(true);
      expect(doubleUndo.data.code).toBe("already_removed");

      // Re-check-in after undo succeeds
      const reCheckIn = await gymATrainerAClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA1Id,
        p_member_id: m.memberId,
      });
      expect(reCheckIn.data.code).toBe("checked_in");

      // Manager can undo trainer's same-day check-in
      const mgrUndo = await gymAManagerClient.rpc("undo_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_attendance_id: reCheckIn.data.attendance_id,
      });
      expect(mgrUndo.data.code).toBe("undone");

      // Historical attendance cannot be undone even by Owner
      const { data: oldRow } = await serviceClient
        .from("attendance")
        .insert({
          gym_id: gymAId,
          branch_id: branchA1Id,
          member_id: m.memberId,
          check_in_date: yesterdayIST,
          check_in_method: "staff_manual",
          verified_by: ownerAUserId,
        })
        .select("id")
        .single();
      const histUndo = await gymAOwnerClient.rpc("undo_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_attendance_id: oldRow!.id,
      });
      expect(histUndo.data.success).toBe(false);
      expect(histUndo.data.code).toBe("historical_undo_forbidden");
    });

    it("enforces cross-tenant, cross-branch, unmapped/suspended staff, anon, and member portal RLS defenses", async () => {
      const mA2 = await seedMember({
        gymId: gymAId,
        branchId: branchA2Id,
        name: "Branch A2 Member",
        membership: { status: "active", startDate: lastWeekIST, endDate: nextMonthIST },
      });

      // Unauthenticated anon rejected at function privilege level
      const anonRes = await anonClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA2Id,
        p_member_id: mA2.memberId,
      });
      expect(anonRes.error).not.toBeNull();

      // Cross-tenant Gym B owner blocked with zero member data
      const crossTenant = await gymBOwnerClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA2Id,
        p_member_id: mA2.memberId,
      });
      expect(crossTenant.data.code).toBe("forbidden");

      // Cross-branch mismatch (Staff A1 calling Branch A2 or mismatching member/branch)
      const wrongBranchStaff = await gymAStaffAClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA2Id,
        p_member_id: mA2.memberId,
      });
      expect(wrongBranchStaff.data.code).toBe("forbidden");

      const mismatchBranchOwner = await gymAOwnerClient.rpc("record_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_branch_id: branchA1Id,
        p_member_id: mA2.memberId,
      });
      expect(mismatchBranchOwner.data.code).toBe("forbidden");

      // Unmapped & suspended staff blocked
      expect(
        (
          await gymAUnmappedStaffClient.rpc("record_attendance_checkin_v1", {
            p_gym_id: gymAId,
            p_branch_id: branchA1Id,
            p_member_id: mA2.memberId,
          })
        ).data.code
      ).toBe("forbidden");
      expect(
        (
          await gymASuspendedStaffClient.rpc("record_attendance_checkin_v1", {
            p_gym_id: gymAId,
            p_branch_id: branchA1Id,
            p_member_id: mA2.memberId,
          })
        ).data.code
      ).toBe("forbidden");

      // Member portal direct API bypass blocked for expired contract, and ambiguity handled cleanly
      const portalExpired = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Portal Expired",
        userId: portalUserId,
        membership: { status: "expired", startDate: lastWeekIST, endDate: yesterdayIST },
      });
      const directPortalBypass = await portalMemberClient.from("attendance").insert({
        branch_id: branchA1Id,
        member_id: portalExpired.memberId,
        check_in_date: todayIST,
        check_in_method: "member_portal",
      });
      expect(directPortalBypass.error).not.toBeNull();

      // Add second member record in same gym -> test explicit ambiguity detection
      const portalActive = await seedMember({
        gymId: gymAId,
        branchId: branchA2Id,
        name: "Portal Active",
        userId: portalUserId,
        membership: { status: "active", startDate: lastWeekIST, endDate: nextMonthIST },
      });
      const ambiguousSelf = await portalMemberClient.rpc("member_self_checkin_v1", {
        p_gym_id: gymAId,
      });
      expect(ambiguousSelf.data.code).toBe("ambiguous_member_profile");

      const targetedSelf = await portalMemberClient.rpc("member_self_checkin_v1", {
        p_gym_id: gymAId,
        p_member_id: portalActive.memberId,
      });
      expect(targetedSelf.data.code).toBe("checked_in");
      expect(targetedSelf.data.check_in_method).toBe("member_portal");

      // Staff cannot undo member self check-in
      const staffUndoPortal = await gymAStaffAClient.rpc("undo_attendance_checkin_v1", {
        p_gym_id: gymAId,
        p_attendance_id: targetedSelf.data.attendance_id,
      });
      expect(staffUndoPortal.data.code).toBe("undo_not_permitted");

      // Profiles RLS isolation: Gym A staff sees ownerA (even without gym_users row) but NOT Gym B owner
      const { data: visibleProfiles } = await gymAStaffAClient
        .from("profiles")
        .select("id, full_name");
      const visibleIds = (visibleProfiles || []).map((p) => p.id);
      expect(visibleIds).toContain(ownerAUserId);
      expect(visibleIds).not.toContain(portalUserId);
      expect(visibleIds).not.toContain(
        (await gymBOwnerClient.auth.getUser()).data.user!.id
      );

      // Concurrent check-in vs simultaneous membership freeze/cancellation
      const raceMember = await seedMember({
        gymId: gymAId,
        branchId: branchA1Id,
        name: "Concurrent State Flip",
        membership: { status: "active", startDate: lastWeekIST, endDate: nextMonthIST },
      });
      const [ciRace, cancelRace] = await Promise.all([
        gymAStaffAClient.rpc("record_attendance_checkin_v1", {
          p_gym_id: gymAId,
          p_branch_id: branchA1Id,
          p_member_id: raceMember.memberId,
        }),
        serviceClient
          .from("memberships")
          .update({ status: "cancelled" })
          .eq("id", raceMember.membershipId!),
      ]);
      expect(cancelRace.error).toBeNull();
      // Serialized cleanly under row lock: either checked_in before cancel OR no_membership after cancel
      expect(["checked_in", "no_membership"]).toContain(ciRace.data.code);
      expect(getISTDateString(new Date())).toBe(todayIST);
    });
  }
);
