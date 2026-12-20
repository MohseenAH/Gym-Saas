import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { type SupabaseClient } from "@supabase/supabase-js";
import { recoverFinalB } from "./final-b-cleanup.mjs";
import crypto from "node:crypto";
import { getISTDateString, getTodayIST } from "@/lib/utils";
import { shiftISTDateString } from "@/lib/attendance-utils";
import { getIsolatedStagingClients } from "../helpers/supabase-test-client";

/**
 * Isolated Hosted Supabase Test Integration Suite for Batch 03-B1
 * (Attendance Security, Atomic RPCs, Eligibility Matrix, Concurrency, Undo & Profiles RLS)
 *
 * Fails closed unless explicit isolated staging credentials (qlnixtidydervmkldiyw)
 * and GYMAPRA_HOSTED_TEST_APPROVED=YES_STAGING_HOSTED_TESTS are verified.
 * Refuses execution against production (isuuitopdcplbmsbboel) or `.env.local`.
 */

describe(
  "Batch 03-B1 Attendance Security, Atomic RPCs & Profiles RLS (Isolated Test DB)",
  () => {
    let createAnonSessionClient: () => SupabaseClient;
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

    let planActiveId: string;

    const createdUserIds: string[] = [];
    const marker = "final-b-" + crypto.randomUUID();
    let planSouthId: string;

    let ownerAUserId: string;
    let staffAUserId: string;
    let portalUserId: string;

    let todayIST: string;
    let yesterdayIST: string;
    let tomorrowIST: string;
    let nextMonthIST: string;
    let lastWeekIST: string;

    const createAuthenticatedUser = async (tag: string) => {
      const email = `${marker}-att-${tag}@gymapra-test.local`;
      const password = crypto.randomUUID() + "Aa1!";
      const { data, error } = await serviceClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        app_metadata: { final_b_run: marker },
        user_metadata: { full_name: `Att ${tag}` },
      });
      if (error || !data.user) {
        throw new Error(`Failed creating test user ${tag}: ${error?.message}`);
      }
      createdUserIds.push(data.user.id);

      await serviceClient.from("profiles").upsert({
        id: data.user.id,
        full_name: `Att ${tag}`,
      }).throwOnError();

      const client = createAnonSessionClient();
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
      const { data: member } = await serviceClient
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
        .single().throwOnError();



      let membershipId: string | null = null;
      if (opts.membership) {
        const { data: ms } = await serviceClient
          .from("memberships")
          .insert({
            gym_id: opts.gymId,
            branch_id: opts.branchId,
            member_id: member.id,
            plan_id: opts.branchId === branchA2Id ? planSouthId : planActiveId,
            start_date: opts.membership.startDate,
            end_date: opts.membership.endDate,
            status: opts.membership.status,
            agreed_fee: opts.membership.agreedFee ?? 1000,
            opening_due_amount: opts.membership.openingDueAmount ?? null,
            is_imported: Boolean(opts.importedAt),
          })
          .select("id")
          .single().throwOnError();

        membershipId = ms.id;
      }

      return { memberId: member.id, membershipId };
    };

    beforeAll(async () => {
      const clients = getIsolatedStagingClients();
      serviceClient = clients.serviceClient;
      anonClient = clients.anonClient;
      createAnonSessionClient = clients.createAnonSessionClient;

      todayIST = getTodayIST();
      yesterdayIST = shiftISTDateString(todayIST, -1);
      tomorrowIST = shiftISTDateString(todayIST, 1);
      nextMonthIST = shiftISTDateString(todayIST, 30);
      lastWeekIST = shiftISTDateString(todayIST, -7);

      console.log("Attendance fixture marker", marker);
      const ownerA = await createAuthenticatedUser("owner-a");
      const mgrA = await createAuthenticatedUser("mgr-a");
      const staffA = await createAuthenticatedUser("staff-a");
      const trainerA = await createAuthenticatedUser("trainer-a");
      const unmappedA = await createAuthenticatedUser("unmapped-a");
      const suspendedA = await createAuthenticatedUser("suspended-a");
      const ownerB = await createAuthenticatedUser("owner-b");
      const portalUser = await createAuthenticatedUser("portal-member");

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
        .insert({ owner_id: ownerAUserId })
        .select("id")
        .single().throwOnError();
      accountAId = acctA!.id;

      const { data: acctB } = await serviceClient
        .from("accounts")
        .insert({ owner_id: ownerB.userId })
        .select("id")
        .single().throwOnError();
      accountBId = acctB!.id;

      const { data: gymA } = await serviceClient
        .from("gyms")
        .insert({ account_id: accountAId, name: marker })
        .select("id")
        .single().throwOnError();
      gymAId = gymA!.id;

      const { data: gymB } = await serviceClient
        .from("gyms")
        .insert({ account_id: accountBId, name: marker })
        .select("id")
        .single().throwOnError();
      gymBId = gymB!.id;

      const { data: branchesA } = await serviceClient
        .from("branches")
        .insert([
          { gym_id: gymAId, name: "Branch A1", is_active: true },
          { gym_id: gymAId, name: "Branch A2", is_active: true },
        ])
        .select("id, name").throwOnError();
      branchA1Id = branchesA!.find((b) => b.name === "Branch A1")!.id;
      branchA2Id = branchesA!.find((b) => b.name === "Branch A2")!.id;

      const { data: branchB } = await serviceClient
        .from("branches")
        .insert({ gym_id: gymBId, name: "Branch B1", is_active: true })
        .select("id")
        .single().throwOnError();
      expect(branchB.id).toBeTruthy();

      const { data: planA } = await serviceClient
        .from("membership_plans")
        .insert({ branch_id: branchA1Id, name: "Monthly Test", duration_days: 30, price: 1000 })
        .select("id")
        .single().throwOnError();
      planActiveId = planA!.id;
      const southPlan = await serviceClient.from("membership_plans").insert({
        branch_id: branchA2Id, name: "South monthly", duration_days: 30, price: 1000,
      }).select("id").single().throwOnError();
      planSouthId = southPlan.data.id;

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
        .select("id, user_id").throwOnError();

      const findGu = (uid: string) => guRows!.find((g) => g.user_id === uid)!.id;
      await serviceClient.from("user_branch_access").insert([
        { gym_user_id: findGu(mgrA.userId), branch_id: branchA1Id },
        { gym_user_id: findGu(staffAUserId), branch_id: branchA1Id },
        { gym_user_id: findGu(trainerA.userId), branch_id: branchA1Id },
        // suspendedA mapped intentionally to verify status='suspended' overrides branch mapping
        { gym_user_id: findGu(suspendedA.userId), branch_id: branchA1Id },
      ]).throwOnError();
    }, 120_000);

    afterAll(async () => {
      if (!serviceClient) return;
      const result = await recoverFinalB(serviceClient, marker, {
        apply: true, approval: marker, expectedUsers: createdUserIds,
      });
      expect(result).toMatchObject({ verifiedEmpty: true });
    }, 120_000);

    const checkIn = (client: SupabaseClient, member: string, branch = branchA1Id, reason?: string) =>
      client.rpc("quick_manual_checkin_v1", {
        p_gym_id: gymAId, p_branch_id: branch, p_member_id: member,
        p_is_override: reason !== undefined, p_override_reason: reason ?? null,
      });
    const undo = (client: SupabaseClient, id: string) =>
      client.rpc("undo_attendance_checkin_v1", { p_gym_id: gymAId, p_attendance_id: id }).throwOnError();
    const history = async (member: string, client = serviceClient) => {
      const result = await client.from("attendance")
        .select("id,member_id,branch_id,check_in_date,check_in_method,verified_by,is_override,override_reason")
        .eq("gym_id", gymAId).eq("member_id", member).order("check_in_date").throwOnError();
      return result.data;
    };
    const activeContract = () => ({ status: "active" as const, startDate: lastWeekIST, endDate: nextMonthIST });

    it("checks in an imported member on the last eligible day with unpaid dues", async () => {
      const m = await seedMember({ gymId: gymAId, branchId: branchA1Id, name: "Expiring",
        importedAt: new Date().toISOString(), membership: {
          ...activeContract(), endDate: todayIST, agreedFee: 1500, openingDueAmount: 500,
        } });
      const { data } = await checkIn(gymAStaffAClient, m.memberId).throwOnError();
      expect(data).toMatchObject({ success: true, already_checked_in: false });
      expect(await history(m.memberId)).toEqual([expect.objectContaining({
        id: data.check_in_id, check_in_method: "staff_manual", verified_by: staffAUserId, is_override: false,
      })]);
    });

    it("preserves the authorized override actor and original reason through renewal and retry", async () => {
      const m = await seedMember({ gymId: gymAId, branchId: branchA1Id, name: "Expired",
        membership: { status: "expired", startDate: lastWeekIST, endDate: yesterdayIST } });
      const attempt = (client: SupabaseClient, reason: string) =>
        checkIn(client, m.memberId, branchA1Id, reason).throwOnError();
      expect((await attempt(gymAStaffAClient, "Exception")).data).toMatchObject({
        success: false, needs_manager_override: true,
      });
      expect((await attempt(gymAManagerClient, " ")).data).toMatchObject({
        success: false, error: "Override reason required (maximum 300 characters)",
      });
      expect(await history(m.memberId)).toEqual([]);
      const { data } = await attempt(gymAManagerClient, "Reception approved grace");
      expect(data.success).toBe(true);
      await serviceClient.from("memberships").insert({ member_id: m.memberId, gym_id: gymAId,
        branch_id: branchA1Id, plan_id: planActiveId, start_date: todayIST, end_date: nextMonthIST,
        status: "active", agreed_fee: 1000 }).throwOnError();
      expect((await checkIn(gymAOwnerClient, m.memberId).throwOnError()).data).toMatchObject({
        already_checked_in: true, check_in_id: data.check_in_id,
      });
      expect(await history(m.memberId, gymAOwnerClient)).toEqual([expect.objectContaining({
        id: data.check_in_id, is_override: true, override_reason: "Reception approved grace",
        verified_by: (await gymAManagerClient.auth.getUser()).data.user!.id,
      })]);
    });

    it.each(["upcoming", "inactive", "suspended", "frozen", "unassigned"] as const)(
      "denies ordinary attendance and owner grace on %s", async state => {
        const m = await seedMember({ gymId: gymAId, branchId: branchA1Id, name: state,
          status: state === "inactive" || state === "suspended" ? state : "active",
          membership: state === "unassigned" ? null : { ...activeContract(),
            status: state === "frozen" ? "frozen" : "active",
            startDate: state === "upcoming" ? tomorrowIST : lastWeekIST },
        });
        const normal = await checkIn(gymAOwnerClient, m.memberId, branchA1Id).throwOnError();
        expect(normal.data).toMatchObject({ success: false, is_expired: false });
        if (state === "frozen" || state === "unassigned") {
          expect(normal.data).toMatchObject({ error: "No eligible membership. Grace requires an expired membership.", needs_manager_override: false });
        }
        expect(await history(m.memberId)).toEqual([]);
        const { data } = await checkIn(gymAOwnerClient, m.memberId, branchA1Id, "Owner request").throwOnError();
        expect(data.success).toBe(false);
        expect(typeof data.error).toBe("string");
        expect(await history(m.memberId)).toEqual([]);
      });

    it("admits an eligible current membership alongside a frozen one", async () => {
      const m = await seedMember({ gymId: gymAId, branchId: branchA1Id, name: "Mixed membership",
        membership: { ...activeContract(), status: "frozen" } });
      await serviceClient.from("memberships").insert({ member_id: m.memberId, gym_id: gymAId,
        branch_id: branchA1Id, plan_id: planActiveId, start_date: todayIST, end_date: nextMonthIST,
        status: "active", agreed_fee: 1000 }).throwOnError();
      const { data } = await checkIn(gymAStaffAClient, m.memberId).throwOnError();
      expect(data).toMatchObject({ success: true, already_checked_in: false });
      expect(await history(m.memberId)).toEqual([expect.objectContaining({ id: data.check_in_id, is_override: false })]);
    });

    it("serializes simultaneous check-ins and enforces same-day privileged undo", async () => {
      const m = await seedMember({ gymId: gymAId, branchId: branchA1Id, name: "Concurrent",
        membership: activeContract() });
      const old = await serviceClient.from("attendance").insert({ gym_id: gymAId, branch_id: branchA1Id,
        member_id: m.memberId, check_in_date: yesterdayIST, check_in_method: "staff_manual",
        verified_by: staffAUserId }).select("id").single().throwOnError();
      const responses = await Promise.all([gymAStaffAClient, gymAOwnerClient, gymAManagerClient]
        .map(client => checkIn(client, m.memberId).throwOnError()));
      const id = responses[0].data.check_in_id;
      expect(responses.every(r => r.data.success && r.data.check_in_id === id)).toBe(true);
      expect(responses.map(r => r.data.already_checked_in).sort()).toEqual([false,true,true]);
      expect((await checkIn(gymAStaffAClient, m.memberId).throwOnError()).data.check_in_id).toBe(id);
      for (const client of [gymATrainerAClient, gymAStaffAClient]) {
        expect((await undo(client,id)).data).toMatchObject({ success: false, code: "forbidden" });
      }
      expect((await undo(gymAOwnerClient,old.data.id)).data.code).toBe("date_locked");
      expect((await history(m.memberId)).map(r => r.id)).toEqual([old.data.id,id]);
      expect((await undo(gymAManagerClient,id)).data.code).toBe("undone");
      expect((await undo(gymAManagerClient,id)).data.code).toBe("already_removed");
      const fresh = await checkIn(gymATrainerAClient,m.memberId).throwOnError();
      expect(fresh.data.already_checked_in).toBe(false);
      expect(fresh.data.check_in_id).not.toBe(id);
      expect((await history(m.memberId)).map(r => r.id)).toEqual([old.data.id,fresh.data.check_in_id]);
      expect(getISTDateString(new Date())).toBe(todayIST);
    });

    it("enforces branch scope, portal eligibility, profile scope and revocation", async () => {
      const south = await seedMember({ gymId: gymAId, branchId: branchA2Id, name: "Portal South",
        userId: portalUserId, membership: activeContract() });
      for (const client of [anonClient,gymBOwnerClient,gymAStaffAClient,gymAUnmappedStaffClient,gymASuspendedStaffClient]) {
        const result = await checkIn(client,south.memberId,branchA2Id);
        expect(result.error?.code).toBe("42501");
        expect(result.data).toBeNull();
      }
      expect((await checkIn(gymAOwnerClient,south.memberId,branchA1Id)).error?.code).toBe("42501");
      expect(await history(south.memberId)).toEqual([]);
      const expired = await seedMember({ gymId: gymAId, branchId: branchA1Id, name: "Portal expired",
        userId: portalUserId, membership: {status:"expired",startDate:lastWeekIST,endDate:yesterdayIST} });
      const direct = await portalMemberClient.from("attendance").insert({gym_id:gymAId,branch_id:branchA1Id,
        member_id:expired.memberId,check_in_date:todayIST,check_in_method:"member_portal"});
      expect(direct.error?.code).toBe("42501");
      const self = (id?: string) => portalMemberClient.rpc("member_self_checkin_v1",
        { p_gym_id: gymAId, p_member_id: id ?? null }).throwOnError();
      expect((await self()).data.code).toBe("ambiguous");
      expect((await self(expired.memberId)).data.code).toBe("expired");
      expect(await history(expired.memberId)).toEqual([]);
      const portal = await self(south.memberId);
      expect(portal.data.success).toBe(true);
      expect((await undo(gymAStaffAClient, portal.data.check_in_id)).data.code).toBe("forbidden");
      expect(await history(south.memberId)).toEqual([expect.objectContaining({
        id:portal.data.check_in_id,check_in_method:"member_portal",
      })]);
      const foreign = (await gymBOwnerClient.auth.getUser()).data.user!.id;
      const profiles = await gymAStaffAClient.from("profiles").select("id")
        .in("id",[ownerAUserId,portalUserId,foreign]).throwOnError();
      expect(profiles.data).toEqual([{id:ownerAUserId}]);

      const race = await seedMember({ gymId:gymAId,branchId:branchA1Id,name:"Concurrent cancel",
        membership:activeContract() });
      const [check] = await Promise.all([checkIn(gymAStaffAClient,race.memberId).throwOnError(),
        serviceClient.from("memberships").update({status:"cancelled"}).eq("id",race.membershipId!)
          .select("id").single().throwOnError()]);
      if (check.data.success) {
        expect((await history(race.memberId)).map(r => r.id)).toEqual([check.data.check_in_id]);
      } else {
        expect(check.data).toMatchObject({success:false,error:"No eligible membership. Grace requires an expired membership.",is_expired:false});
        expect(await history(race.memberId)).toEqual([]);
      }
    });
  }
);
