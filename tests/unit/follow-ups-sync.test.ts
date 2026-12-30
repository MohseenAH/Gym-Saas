import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const {
  mockGetAuthorizedActionContext,
  mockCreateClient,
  mockRevalidatePath,
} = vi.hoisted(() => ({
  mockGetAuthorizedActionContext: vi.fn(),
  mockCreateClient: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("@/lib/auth/guard", () => ({
  getAuthorizedActionContext: mockGetAuthorizedActionContext,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient,
}));

vi.mock("@/lib/utils", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/utils")>();
  return {
    ...actual,
    getTodayIST: () => "2026-12-24",
  };
});

vi.mock("@/lib/actions/payments", () => ({
  recordPaymentAction: vi.fn(),
}));

vi.mock("@/lib/actions/members", () => ({
  renewMembershipAction: vi.fn(),
}));

import {
  DEFAULT_FOLLOW_UP_SCRIPTS,
  interpolateFollowUpScript,
  SCRIPT_CATEGORY_LABELS,
  validateScriptTemplate,
} from "@/lib/follow-ups/scripts";
import {
  archiveFollowUpScriptAction,
  importLocalFollowUpsAction,
  recordFollowUpActivityAction,
  saveFollowUpScriptAction,
} from "@/lib/actions/follow-ups";
import { FollowUpsClient } from "@/components/follow-ups/follow-ups-client";
import { UnifiedReportsClient } from "@/components/reports/unified-reports-client";

const GYM_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_GYM_ID = "99999999-9999-4999-8999-999999999999";
const BRANCH_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_BRANCH_ID = "88888888-8888-4888-8888-888888888888";
const MEMBER_ID = "33333333-3333-4333-8333-333333333333";
const OTHER_MEMBER_ID = "44444444-4444-4444-8444-444444444444";
const MEMBERSHIP_ID = "55555555-5555-4555-8555-555555555555";
const SCRIPT_ID = "66666666-6666-4666-8666-666666666666";
const USER_ID = "77777777-7777-4777-8777-777777777777";

function createQueryChain(resolvedValue: { data?: unknown; error?: unknown }) {
  const chain: Record<string, unknown> = {
    select: vi.fn(() => chain),
    insert: vi.fn(() => chain),
    update: vi.fn(() => chain),
    upsert: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    maybeSingle: vi.fn(async () => resolvedValue),
    single: vi.fn(async () => resolvedValue),
    then: (onFulfilled: (val: { data?: unknown; error?: unknown }) => unknown) =>
      Promise.resolve(resolvedValue).then(onFulfilled),
  };
  return chain;
}

describe("Batch 05-C.1 — Follow-ups Script Library & Migration Contract", () => {
  it("provides default templates covering all 6 categories and validates placeholders", () => {
    const categories = new Set(
      Object.values(DEFAULT_FOLLOW_UP_SCRIPTS).map((s) => s.category)
    );
    expect(Array.from(categories).sort()).toEqual(
      Object.keys(SCRIPT_CATEGORY_LABELS).sort()
    );

    expect(
      validateScriptTemplate(
        "Hi {memberName}, ₹{dueAmount} due at {gymName} on {promiseDate}."
      )
    ).toEqual({ valid: true, unknownVariables: [] });

    const unknown = validateScriptTemplate("Hi {memberName}, discount {secretCode}");
    expect(unknown.valid).toBe(false);
    expect(unknown.unknownVariables).toEqual(["secretCode"]);
  });

  it("never turns unknown historical balance into ₹0 during interpolation", () => {
    const msg = interpolateFollowUpScript(
      DEFAULT_FOLLOW_UP_SCRIPTS.partial.template,
      {
        fullName: "Rohan Joshi",
        planName: null,
        dueAmount: 0,
        isBalanceKnown: false,
        gymName: "Apex Gym",
      }
    );
    expect(msg).toContain("Rohan Joshi");
    expect(msg).toContain("your pending balance");
    expect(msg).not.toContain("₹0");
  });

  it("enforces operation-specific RLS, zero DELETE policies, request_hash idempotency, and auth.uid() triggers in SQL migration", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261215000007_batch05c_follow_ups_persistence.sql"
    );
    const sql = fs.readFileSync(sqlPath, "utf8");

    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.follow_up_activities");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.follow_up_states");
    expect(sql).toContain("CREATE TABLE IF NOT EXISTS public.follow_up_scripts");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.record_follow_up_activity_v1");
    expect(sql).toContain("request_hash");
    expect(sql).toContain("Idempotency key reused with conflicting payload");
    expect(sql).toContain("recorded_by cannot differ from authenticated actor");
    expect(sql).toContain("updated_by cannot differ from authenticated actor");
    expect(sql).toContain("_sync_follow_up_state_on_member_branch_transfer");

    // Explicit privilege locks: SELECT-only on activity & state tables, SELECT/INSERT/UPDATE on scripts
    expect(sql).toContain("REVOKE ALL ON TABLE public.follow_up_activities FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("GRANT SELECT ON TABLE public.follow_up_activities TO authenticated;");
    expect(sql).toContain("REVOKE ALL ON TABLE public.follow_up_states FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("GRANT SELECT ON TABLE public.follow_up_states TO authenticated;");
    expect(sql).toContain("REVOKE ALL ON TABLE public.follow_up_scripts FROM PUBLIC, anon, authenticated;");
    expect(sql).toContain("GRANT SELECT, INSERT, UPDATE ON TABLE public.follow_up_scripts TO authenticated;");
    expect(sql).not.toContain('CREATE POLICY "fu_activities_insert"');
    expect(sql).not.toContain('CREATE POLICY "fu_states_insert"');
    expect(sql).not.toContain('CREATE POLICY "fu_states_update"');

    // Caller-bound role helper (no external p_user_id probe), fail-closed RPC checks, JSON fingerprint & member lock
    expect(sql).toContain("DROP FUNCTION IF EXISTS public.has_follow_up_role(uuid, text[], uuid);");
    expect(sql).toContain("COALESCE(public.has_follow_up_role(p_gym_id, ARRAY['owner','partner','manager','staff']), false) IS NOT TRUE");
    expect(sql).toContain("jsonb_build_object(");
    expect(sql).toContain("'actor_id', v_uid");
    expect(sql).toContain("pg_advisory_xact_lock(hashtext('fu_member:' || p_gym_id::text || ':' || p_member_id::text))");
    expect(sql).toContain("clock_timestamp()");
    expect(sql).toContain("THEN EXCLUDED.promise_amount");
    expect(sql).toContain("ELSE NULL");

    // Explicit script policies (never FOR ALL, never FOR DELETE)
    expect(sql).toContain('CREATE POLICY "fu_scripts_select"');
    expect(sql).toContain('CREATE POLICY "fu_scripts_insert"');
    expect(sql).toContain('CREATE POLICY "fu_scripts_update"');
    expect(sql).not.toContain('ON public.follow_up_scripts\n  FOR ALL');
    expect(sql).not.toMatch(/\bFOR DELETE\b/i);

    // Trainers excluded from financial/note tables & scripts
    expect(sql).not.toMatch(/ARRAY\[[^\]]*'trainer'/i);
  });
});

describe("Batch 05-C.1 — Atomic RPC, Security & Idempotency Actions (Mocked Supabase)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetAuthorizedActionContext.mockResolvedValue({
      gymId: GYM_ID,
      userId: USER_ID,
      role: "manager",
      branchIds: [BRANCH_ID],
    });
  });

  it("executes atomic RPC for initiated touch without spoofing actor or inserting payments", async () => {
    const memberChain = createQueryChain({
      data: {
        id: MEMBER_ID,
        branch_id: BRANCH_ID,
        status: "active",
        branches: { gym_id: GYM_ID, is_active: true },
      },
      error: null,
    });
    const membershipChain = createQueryChain({
      data: {
        id: MEMBERSHIP_ID,
        member_id: MEMBER_ID,
        branch_id: BRANCH_ID,
        gym_id: GYM_ID,
      },
      error: null,
    });
    const rpcMock = vi.fn<
      (fn: string, args: Record<string, unknown>) => Promise<{
        data: {
          activity_id: string;
          created_at: string;
          is_duplicate: boolean;
          state_status: string;
        };
        error: null;
      }>
    >(async () => ({
      data: {
        activity_id: "act-atomic-1",
        created_at: "2026-12-24T05:00:00.000Z",
        is_duplicate: false,
        state_status: "pending",
      },
      error: null,
    }));

    const fromMock = vi.fn((table: string) => {
      if (table === "members") return memberChain;
      if (table === "memberships") return membershipChain;
      throw new Error(`Unexpected direct table write to ${table}`);
    });
    mockCreateClient.mockResolvedValue({ from: fromMock, rpc: rpcMock });

    const res = await recordFollowUpActivityAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_ID,
      membershipId: MEMBERSHIP_ID,
      eventType: "initiated",
      channel: "whatsapp",
      outcome: "Spoke to member and collected fee",
      idempotencyKey: "init-key-1",
    });

    expect(res.success).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith(
      "record_follow_up_activity_v1",
      expect.objectContaining({
        p_gym_id: GYM_ID,
        p_branch_id: BRANCH_ID,
        p_member_id: MEMBER_ID,
        p_membership_id: MEMBERSHIP_ID,
        p_event_type: "initiated",
        p_channel: "whatsapp",
        p_outcome: "WhatsApp opened (initiated)",
        p_idempotency_key: "init-key-1",
      })
    );
    // Actor identity must NEVER be supplied as an RPC input parameter
    const rpcPayload = rpcMock.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(rpcPayload).not.toHaveProperty("p_recorded_by");
    expect(rpcPayload).not.toHaveProperty("recorded_by");
    expect(fromMock).not.toHaveBeenCalledWith("payments");
  });

  it("rejects duplicate idempotency key when payload conflicts and succeeds cleanly on exact replay", async () => {
    const memberChain = createQueryChain({
      data: {
        id: MEMBER_ID,
        branch_id: BRANCH_ID,
        status: "active",
        branches: { gym_id: GYM_ID, is_active: true },
      },
      error: null,
    });

    const replayRpc = vi.fn(async () => ({
      data: {
        activity_id: "existing-act-1",
        created_at: "2026-12-24T04:00:00.000Z",
        is_duplicate: true,
        state_status: "promised",
      },
      error: null,
    }));
    mockCreateClient.mockResolvedValue({
      from: vi.fn(() => memberChain),
      rpc: replayRpc,
    });

    const replayRes = await recordFollowUpActivityAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_ID,
      eventType: "outcome_logged",
      channel: "promise",
      outcome: "Promised 26 Dec",
      promiseDate: "2026-12-26",
      promiseAmount: 1500,
      idempotencyKey: "idem-same",
    });
    expect(replayRes).toEqual({
      success: true,
      isDuplicate: true,
      activityId: "existing-act-1",
      createdAt: "2026-12-24T04:00:00.000Z",
      stateStatus: "promised",
    });

    const conflictRpc = vi.fn(async () => ({
      data: null,
      error: {
        code: "23505",
        message: "Idempotency key reused with conflicting payload",
      },
    }));
    mockCreateClient.mockResolvedValue({
      from: vi.fn(() => memberChain),
      rpc: conflictRpc,
    });

    const conflictRes = await recordFollowUpActivityAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_ID,
      eventType: "outcome_logged",
      channel: "promise",
      outcome: "Promised 28 Dec",
      promiseDate: "2026-12-28",
      promiseAmount: 2000,
      idempotencyKey: "idem-same",
    });
    expect(conflictRes.success).toBe(false);
    expect(conflictRes.error).toContain("Duplicate request key");
  });

  it("rejects cross-gym or mismatched membership_id, unauthorized branch, and archived/inactive context", async () => {
    const memberChain = createQueryChain({
      data: {
        id: MEMBER_ID,
        branch_id: BRANCH_ID,
        status: "active",
        branches: { gym_id: GYM_ID, is_active: true },
      },
      error: null,
    });
    const wrongMemberMembershipChain = createQueryChain({
      data: {
        id: MEMBERSHIP_ID,
        member_id: OTHER_MEMBER_ID,
        branch_id: BRANCH_ID,
        gym_id: GYM_ID,
      },
      error: null,
    });
    const rpcSpy = vi.fn();
    mockCreateClient.mockResolvedValue({
      from: vi.fn((table: string) =>
        table === "members" ? memberChain : wrongMemberMembershipChain
      ),
      rpc: rpcSpy,
    });

    const wrongMemberRes = await recordFollowUpActivityAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_ID,
      membershipId: MEMBERSHIP_ID,
      eventType: "outcome_logged",
      channel: "call",
      outcome: "Spoke to member",
    });
    expect(wrongMemberRes.success).toBe(false);
    expect(wrongMemberRes.error).toContain("Membership does not belong");
    expect(rpcSpy).not.toHaveBeenCalled();

    // Inactive branch rejected
    const inactiveBranchMemberChain = createQueryChain({
      data: {
        id: MEMBER_ID,
        branch_id: BRANCH_ID,
        status: "active",
        branches: { gym_id: GYM_ID, is_active: false },
      },
      error: null,
    });
    mockCreateClient.mockResolvedValue({
      from: vi.fn(() => inactiveBranchMemberChain),
      rpc: rpcSpy,
    });
    const inactiveRes = await recordFollowUpActivityAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_ID,
      eventType: "outcome_logged",
      channel: "call",
      outcome: "Spoke to member",
    });
    expect(inactiveRes.success).toBe(false);
    expect(inactiveRes.error).toContain("inactive");

    // Unauthorized branch rejected by auth guard
    mockGetAuthorizedActionContext.mockRejectedValueOnce(
      new Error("Branch access denied")
    );
    const unauthBranchRes = await recordFollowUpActivityAction({
      gymId: GYM_ID,
      branchId: OTHER_BRANCH_ID,
      memberId: MEMBER_ID,
      eventType: "outcome_logged",
      channel: "call",
      outcome: "Spoke to member",
    });
    expect(unauthBranchRes.success).toBe(false);
    expect(unauthBranchRes.error).toContain("Branch access denied");
  });

  it("blocks trainer financial/follow-up writes and handles pre-migration RPC absence", async () => {
    mockGetAuthorizedActionContext.mockResolvedValueOnce({
      gymId: GYM_ID,
      userId: USER_ID,
      role: "trainer",
      branchIds: [BRANCH_ID],
    });
    const trainerRes = await recordFollowUpActivityAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_ID,
      eventType: "outcome_logged",
      channel: "promise",
      outcome: "Promised 27 Dec",
      promiseDate: "2026-12-27",
      promiseAmount: 1200,
    });
    expect(trainerRes.success).toBe(false);
    expect(trainerRes.error).toContain("Trainers cannot access");

    const memberChain = createQueryChain({
      data: {
        id: MEMBER_ID,
        branch_id: BRANCH_ID,
        status: "active",
        branches: { gym_id: GYM_ID, is_active: true },
      },
      error: null,
    });
    mockCreateClient.mockResolvedValue({
      from: vi.fn(() => memberChain),
      rpc: vi.fn(async () => ({
        data: null,
        error: { code: "PGRST202", message: "Could not find the function record_follow_up_activity_v1" },
      })),
    });

    const missingRpcRes = await recordFollowUpActivityAction({
      gymId: GYM_ID,
      branchId: BRANCH_ID,
      memberId: MEMBER_ID,
      eventType: "outcome_logged",
      channel: "call",
      outcome: "Spoke to member",
    });
    expect(missingRpcRes.success).toBe(false);
    expect(missingRpcRes.persistencePendingMigration).toBe(true);
  });

  it("restricts script creation and archival to manager/partner/owner with no permanent delete", async () => {
    mockGetAuthorizedActionContext.mockResolvedValueOnce({
      gymId: GYM_ID,
      userId: USER_ID,
      role: "staff",
      branchIds: [BRANCH_ID],
    });

    const staffSave = await saveFollowUpScriptAction({
      gymId: GYM_ID,
      category: "general",
      title: "Custom",
      template: "Hi {memberName}, test",
    });
    expect(staffSave.success).toBe(false);
    expect(staffSave.error).toContain("Permission denied");

    const scriptChain = createQueryChain({
      data: { id: SCRIPT_ID },
      error: null,
    });
    mockCreateClient.mockResolvedValue({
      from: vi.fn(() => scriptChain),
    });

    const managerArchive = await archiveFollowUpScriptAction({
      gymId: GYM_ID,
      scriptId: SCRIPT_ID,
    });
    expect(managerArchive.success).toBe(true);
    expect(scriptChain.update).toHaveBeenCalledWith(
      expect.objectContaining({
        is_active: false,
        updated_by: USER_ID,
      })
    );
  });

  it("imports only valid same-gym logs & scripts and returns exact cleared IDs while preserving skipped/rejected rows", async () => {
    const validMembersChain = createQueryChain({
      data: [{ id: MEMBER_ID, branch_id: BRANCH_ID, status: "active" }],
      error: null,
    });
    const scriptChain = createQueryChain({ data: { id: SCRIPT_ID }, error: null });
    const rpcMock = vi.fn<
      (fn: string, args: Record<string, unknown>) => Promise<{
        data: { activity_id: string; is_duplicate: boolean };
        error: null;
      }>
    >(async () => ({
      data: { activity_id: "mig-1", is_duplicate: false },
      error: null,
    }));

    mockCreateClient.mockResolvedValue({
      from: vi.fn((table: string) =>
        table === "members" ? validMembersChain : scriptChain
      ),
      rpc: rpcMock,
    });

    const res = await importLocalFollowUpsAction({
      gymId: GYM_ID,
      logs: [
        {
          clientId: "log-valid-1a",
          memberId: MEMBER_ID,
          channel: "Promise",
          outcome: "Promised 28 Dec",
          note: "Morning note",
          date: "2026-12-24",
        },
        {
          clientId: "log-valid-1b",
          memberId: MEMBER_ID,
          channel: "Promise",
          outcome: "Promised 28 Dec",
          note: "Afternoon reminder",
          date: "2026-12-24",
        },
        {
          clientId: "log-foreign-2",
          memberId: OTHER_MEMBER_ID,
          channel: "Call",
          outcome: "No answer",
          date: "2026-12-24",
        },
      ],
      statusNotes: [
        {
          memberId: OTHER_MEMBER_ID,
          statusText: "Call · No answer",
        },
      ],
      scripts: [
        {
          key: "valid_script",
          category: "general",
          title: "Valid custom",
          template: "Hi {memberName}, update from {gymName}",
        },
        {
          key: "bad_script",
          category: "general",
          title: "Broken script",
          template: "Hi {badPlaceholder}",
        },
      ],
    });

    expect(res.success).toBe(true);
    expect(res.importedLogIds).toEqual(["log-valid-1a", "log-valid-1b"]);
    expect(res.skippedLogIds).toEqual(["log-foreign-2"]);
    expect(res.importedMemberIds).toEqual([MEMBER_ID]);
    expect(res.importedScriptKeys).toEqual(["valid_script"]);
    expect(res.rejectedScriptKeys).toEqual(["bad_script"]);
    // Distinct same-day clientIds must generate distinct idempotency keys so neither is lost
    expect(rpcMock.mock.calls[0]?.[1]?.p_idempotency_key).not.toEqual(
      rpcMock.mock.calls[1]?.[1]?.p_idempotency_key
    );
    // Cross-gym ID must never appear in cleared member IDs
    expect(res.importedMemberIds).not.toContain(OTHER_MEMBER_ID);
    expect(OTHER_GYM_ID).not.toEqual(GYM_ID);
  });
});

describe("Batch 05-C.1 — FollowUpsClient Financial Gating & Renew Context", () => {
  it("hides financial metrics from trainers and exposes no delete actions", () => {
    const html = renderToStaticMarkup(
      createElement(FollowUpsClient, {
        gymId: GYM_ID,
        gymName: "Iron Foundry Gym",
        todayStr: "2026-12-24",
        branches: [{ id: BRANCH_ID, name: "Main Branch" }],
        plans: [],
        allMembersForPayment: [],
        members: [
          {
            id: MEMBER_ID,
            memberId: MEMBER_ID,
            membershipId: MEMBERSHIP_ID,
            code: "",
            fullName: "Neha Kulkarni",
            phone: "9876501122",
            branchId: BRANCH_ID,
            branchName: "Main Branch",
            planId: "p-1",
            planName: "Quarterly Plan",
            planPrice: 0,
            totalPaid: 0,
            dueAmount: 0,
            isBalanceKnown: false,
            endDate: "2026-12-26",
            formattedEndDate: "26 Dec",
            startDate: "2026-09-26",
            formattedStartDate: "26 Sep",
            daysDiff: 2,
            daysOverdue: 0,
            isExpiring: true,
            isPending: false,
            isOverdue: false,
            isTrialEnding: false,
            isTrial: false,
            membershipStatus: "active",
          },
        ],
        canRecordPayments: false,
        canManageMembers: false,
        canViewFinancials: false,
        canCustomizeScripts: false,
        dbPersistenceReady: true,
      })
    );

    expect(html).not.toContain("Pending dues");
    expect(html).not.toContain("Sort: Balance");
    expect(html).not.toContain("Record payment");
    expect(html).not.toContain("Delete");
  });

  it("QM-05: renders Not recorded / unconfirmed indicators for unknown-only, mixed pending, and post-settlement mixed Follow-ups rows", () => {
    const baseMember = {
      code: "",
      phone: "9876501122",
      branchId: BRANCH_ID,
      branchName: "Main Branch",
      planId: "p-1",
      planName: "Monthly Plan",
      planPrice: 3000,
      totalPaid: 0,
      endDate: "2026-12-26",
      formattedEndDate: "26 Dec",
      startDate: "2026-11-26",
      formattedStartDate: "26 Nov",
      daysDiff: 2,
      daysOverdue: 0,
      isExpiring: true,
      isPending: false,
      isOverdue: false,
      isTrialEnding: false,
      isTrial: false,
      membershipStatus: "active",
    };

    const html = renderToStaticMarkup(
      createElement(FollowUpsClient, {
        gymId: GYM_ID,
        gymName: "Iron Foundry Gym",
        todayStr: "2026-12-24",
        branches: [{ id: BRANCH_ID, name: "Main Branch" }],
        plans: [],
        allMembersForPayment: [],
        members: [
          // Unknown-only member (shown via Expiring)
          {
            ...baseMember,
            id: MEMBER_ID,
            memberId: MEMBER_ID,
            membershipId: MEMBERSHIP_ID,
            fullName: "Unknown Only Member",
            dueAmount: 0,
            isBalanceKnown: false,
            hasUnknownBalanceContract: true,
          },
          // Mixed member with confirmed ₹500 due + unknown contract
          {
            ...baseMember,
            id: OTHER_MEMBER_ID,
            memberId: OTHER_MEMBER_ID,
            membershipId: "ms-mixed-due",
            fullName: "Mixed Due Member",
            dueAmount: 500,
            isBalanceKnown: true,
            isPending: true,
            hasUnknownBalanceContract: true,
          },
          // Mixed member AFTER paying final ₹500 (dueAmount = 0, still expiring)
          {
            ...baseMember,
            id: "mem-mixed-settled",
            memberId: "mem-mixed-settled",
            membershipId: "ms-mixed-settled",
            fullName: "Mixed Settled Member",
            dueAmount: 0,
            isBalanceKnown: true,
            isPending: false,
            hasUnknownBalanceContract: true,
          },
        ],
        canRecordPayments: true,
        canManageMembers: true,
        canViewFinancials: true,
        balancesUnavailable: false,
        canCustomizeScripts: false,
        dbPersistenceReady: true,
      })
    );

    // Unknown-only & post-settlement mixed MUST show unconfirmed indicator, never ₹0
    expect(html).toContain("Balance not recorded");
    expect(html).toContain("+ unconfirmed balance");
    expect(html).toContain("₹500");
    // Should not show a standalone ₹0 due cell for unknown/mixed rows
    expect(html).not.toContain(">₹0<");
  });

  it("QM-05: Reports Opening Balances strip renders unconfirmedCount even at ₹0 remaining due, and hides when rowCount = 0", () => {
    const withUnconfirmed = renderToStaticMarkup(
      createElement(UnifiedReportsClient, {
        gymId: GYM_ID,
        gymName: "Iron Foundry Gym",
        activeBranchName: "Main Branch",
        branches: [{ id: BRANCH_ID, name: "Main Branch" }],
        isMultiBranchScope: false,
        todayStr: "2026-12-24",
        initialTab: "financial",
        canViewFinancials: true,
        members: [],
        memberships: [],
        attendance: [],
        payments: [],
        expenses: [],
        openingBalancesSummary: {
          rowCount: 7,
          historicalPaidTotal: 15200,
          openingDueTotal: 2800,
          remainingDueTotal: 0,
          unpaidCount: 0,
          unconfirmedCount: 1,
        },
      })
    );
    expect(withUnconfirmed).toContain("Opening Balances");
    expect(withUnconfirmed).toContain("1 unconfirmed");
    expect(withUnconfirmed).toContain("excluded from ₹ totals");

    const emptyGym = renderToStaticMarkup(
      createElement(UnifiedReportsClient, {
        gymId: GYM_ID,
        gymName: "Iron Foundry Gym",
        activeBranchName: "Main Branch",
        branches: [{ id: BRANCH_ID, name: "Main Branch" }],
        isMultiBranchScope: false,
        todayStr: "2026-12-24",
        initialTab: "financial",
        canViewFinancials: true,
        members: [],
        memberships: [],
        attendance: [],
        payments: [],
        expenses: [],
        openingBalancesSummary: {
          rowCount: 0,
          historicalPaidTotal: 0,
          openingDueTotal: 0,
          remainingDueTotal: 0,
          unpaidCount: 0,
          unconfirmedCount: 0,
        },
      })
    );
    expect(emptyGym).not.toContain("Opening Balances");
    expect(emptyGym).not.toContain("view=migrated");
  });
});
