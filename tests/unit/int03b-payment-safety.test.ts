import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const mockRpc = vi.fn();
const mockFrom = vi.fn();
const mockRevalidatePath = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/auth/guard", () => ({
  getAuthorizedActionContext: vi.fn().mockResolvedValue({
    gymId: "11111111-1111-4111-8111-111111111111",
    role: "manager",
    branchIds: ["22222222-2222-4222-8222-222222222222"],
  }),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({
    rpc: (...args: unknown[]) => mockRpc(...args),
    from: (...args: unknown[]) => mockFrom(...args),
  }),
}));

vi.mock("@/lib/actions/attendance", () => ({
  staffCheckInAction: vi.fn(),
}));

vi.mock("@/lib/actions/members", () => ({
  updateMemberAction: vi.fn(),
  renewMembershipAction: vi.fn(),
}));

// Render the Record payment dialog body & footer in SSR unit tests so we can assert
// MemberProfileClient's exact fail-closed behavior without mutating production code.
vi.mock("@/components/members/member-form-primitives", async () => {
  const actual = await vi.importActual<
    typeof import("@/components/members/member-form-primitives")
  >("@/components/members/member-form-primitives");
  return {
    ...actual,
    ResponsiveMemberDialog: ({
      title,
      children,
      footer,
    }: {
      title: string;
      children: React.ReactNode;
      footer?: React.ReactNode;
    }) =>
      title === "Record payment"
        ? React.createElement(
            "section",
            { "data-testid": "mp-record-payment-dialog" },
            children,
            React.createElement("footer", null, footer)
          )
        : null,
  };
});

import {
  mapPaymentRpcErrorMessage,
  recordPaymentAction,
} from "@/lib/actions/payments";
import { MemberProfileClient } from "@/components/members/member-profile-client";

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261229000001_int03b_payment_safety_and_staff_contracts.sql"
);

describe("INT-03B — SQL Migration Contract Checks", () => {
  const sql = fs.readFileSync(MIGRATION_PATH, "utf8");

  it("hardens record_payment_v1 to reject null/cancelled/unknown contracts while keeping frozen collectible", () => {
    const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.record_payment_v1(");
    const end = sql.indexOf("CREATE OR REPLACE FUNCTION public.verify_or_reject_payment_v1(");
    const body = sql.slice(start, end);

    expect(body).toContain("SECURITY DEFINER SET search_path = ''");
    expect(body).toContain("IF p_membership_id IS NULL THEN");
    expect(body).toContain("USING ERRCODE = '22023'");
    expect(body).not.toContain("ORDER BY ms.end_date DESC LIMIT 1");
    expect(body).toContain("_compute_membership_due_locked(p_membership_id)");
    expect(body).toContain("SELECT ms.status INTO v_ms_status");
    expect(body).toContain("IF v_ms_status = 'cancelled' THEN");
    expect(body).not.toContain("v_ms_status = 'frozen'");
    expect(body).toContain("v_due.is_unknown_history IS TRUE OR v_due.remaining_due IS NULL");
    expect(body).toContain("IF v_amount > v_due.remaining_due THEN");
    expect(body).not.toContain("p_payment_status IN ('paid', 'partial') AND v_amount > v_due.remaining_due");
    expect(body).toContain("FROM PUBLIC, anon;");
    expect(body).toContain("TO authenticated, service_role;");
  });

  it("hardens verify_or_reject_payment_v1 approve path and preserves reject on cancelled pending payments", () => {
    const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.verify_or_reject_payment_v1(");
    const end = sql.indexOf("CREATE OR REPLACE FUNCTION public.get_staff_payment_contracts_v1(");
    const body = sql.slice(start, end);

    const approveStart = body.indexOf("IF p_action = 'approve' THEN");
    const rejectStart = body.indexOf("-- Reject path remains allowed");
    const approveBody = body.slice(approveStart, rejectStart);
    const rejectBody = body.slice(rejectStart);

    expect(approveBody).toContain("IF v_pay.membership_id IS NULL THEN");
    expect(approveBody).toContain("IF v_ms_status = 'cancelled' THEN");
    expect(approveBody).not.toContain("v_ms_status = 'frozen'");
    expect(approveBody).toContain("v_due.is_unknown_history IS TRUE OR v_due.remaining_due IS NULL");
    expect(approveBody).toContain("v_pay.amount > v_due.remaining_due");
    expect(rejectBody).not.toContain("cancelled membership contract");
    expect(rejectBody).toContain("SET payment_status = 'rejected'");
    expect(body).toContain("FROM PUBLIC, anon;");
    expect(body).toContain("TO authenticated, service_role;");
  });

  it("defines scoped get_staff_payment_contracts_v1 with branch authorization, non-imported renewal parity, and no ledger row exposure", () => {
    const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.get_staff_payment_contracts_v1(");
    const end = sql.indexOf("CREATE OR REPLACE FUNCTION public.assign_membership_v1(");
    const body = sql.slice(start, end);

    expect(body).toContain("SECURITY DEFINER");
    expect(body).toContain("SET search_path = ''");
    expect(body).toContain("has_gym_role(p_gym_id, ARRAY['owner', 'partner', 'manager', 'staff']");
    expect(body).toContain("public.has_branch_access(ms.branch_id, v_uid)");
    expect(body).toContain("ms.status <> 'cancelled'");
    expect(body).not.toContain("ms.status <> 'frozen'");
    // Non-imported renewals (is_imported = false) of migrated members (imported_at IS NOT NULL)
    // must calculate confirmed dues rather than returning NULL.
    expect(body).toContain("WHEN COALESCE(ms.is_imported, false) THEN");
    expect(body).not.toContain("m.imported_at IS NOT NULL");
    expect(body).toContain("ELSE NULL");
    expect(body).not.toContain("p.notes");
    expect(body).toContain("FROM PUBLIC, anon;");
    expect(body).toContain("TO authenticated, service_role;");
  });

  it("adds nested-payment result verification and service_role grant to assign_membership_v1", () => {
    const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.assign_membership_v1(");
    const body = sql.slice(start);

    expect(body).toContain("SECURITY DEFINER SET search_path = ''");
    expect(body).toContain("v_pay_res := public.record_payment_v1(");
    expect(body).toContain("v_pay_res->>'success' IS DISTINCT FROM 'true'");
    expect(body).toContain("v_pay_res->>'is_duplicate' IS DISTINCT FROM 'false'");
    expect(body).toContain("v_pay_res->>'membership_id' IS DISTINCT FROM v_ms_id::text");
    expect(body).toContain("NULLIF(v_pay_res->>'payment_id', '') IS NULL");
    expect(body).toContain("FROM PUBLIC, anon;");
    expect(body).toContain("TO authenticated, service_role;");
  });

  it("verifies RLS posture, service_role grants, pending overpayment, and migrated renewal checks in staging SQL script", () => {
    const verifyPath = path.resolve(
      process.cwd(),
      "supabase/tests/int03b_payment_safety_verify.sql"
    );
    const verifySql = fs.readFileSync(verifyPath, "utf8");
    expect(verifySql).toContain("relrowsecurity");
    expect(verifySql).toContain("cmd IN ('INSERT', 'UPDATE', 'DELETE')");
    expect(verifySql).toContain("has_function_privilege('service_role'");
    expect(verifySql).toContain("'pending'");
    expect(verifySql).toContain("MIGRATED_MEMBER_RENEWAL_MS_ID");
    expect(verifySql).toContain("has_nested_guard");
  });
});

describe("INT-03B — recordPaymentAction & Error Mapping Parity", () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockFrom.mockReset();
    mockRevalidatePath.mockReset();
  });

  it("rejects missing, null, empty, and invalid membershipId before calling RPC", async () => {
    const base = {
      gymId: "11111111-1111-4111-8111-111111111111",
      branchId: "22222222-2222-4222-8222-222222222222",
      memberId: "33333333-3333-4333-8333-333333333333",
      amount: 500,
      paymentDate: "2026-12-29",
    };

    for (const invalidId of [null, undefined, "", "not-a-uuid"]) {
      const res = await recordPaymentAction({
        ...base,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        membershipId: invalidId as any,
      });
      expect(res.success).toBe(false);
    }

    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("maps DB guard error messages to clear user-facing errors", () => {
    expect(
      mapPaymentRpcErrorMessage("Membership contract is required to record a payment")
    ).toBe("A membership contract is required to record a payment.");
    expect(
      mapPaymentRpcErrorMessage(
        "Cannot record payment against a contract with an unknown opening balance"
      )
    ).toBe(
      "Cannot record payment against a contract with an unknown opening balance. Confirm the opening balance first."
    );
    expect(
      mapPaymentRpcErrorMessage(
        "Cannot record payment against a cancelled membership contract"
      )
    ).toBe("Cannot record payment against a cancelled membership contract.");
    expect(
      mapPaymentRpcErrorMessage(
        "Payment amount exceeds known outstanding dues (200.00 remaining)"
      )
    ).toBe("Payment amount exceeds known outstanding dues (200.00 remaining)");
  });
});

describe("INT-03B — MemberProfileClient Payment Safety Regressions", () => {
  const baseProps = {
    gymId: "gym-1",
    gymName: "Iron Foundry Gym",
    gymPhone: "9876543210",
    todayStr: "2026-12-29",
    permissions: {
      canManageMembers: true,
      canRecordPayments: true,
      canRecordAttendance: true,
    },
    member: {
      id: "mem-1",
      fullName: "Aarav Sharma",
      phone: "9876543210",
      email: null,
      branchId: "branch-1",
      branchName: "Main Branch",
      status: "active" as const,
      notes: null,
      createdAt: "2026-06-01T00:00:00Z",
      userId: null,
    },
    branches: [{ id: "branch-1", name: "Main Branch" }],
    plans: [{ id: "plan-1", name: "Monthly", price: 1500, durationDays: 30 }],
    payments: [],
    attendance: [],
    totalWorkouts: 0,
    currentMonthAttendance: 0,
  };

  it("blocks submission and shows Retry when financialReadError is true", () => {
    const html = renderToStaticMarkup(
      React.createElement(MemberProfileClient, {
        ...baseProps,
        activeMembership: {
          id: "ms-1",
          planId: "plan-1",
          planName: "Monthly",
          planPrice: 1500,
          durationDays: 30,
          startDate: "2026-12-01",
          endDate: "2026-12-31",
          status: "active",
          daysLeft: 2,
          isUpcoming: false,
          daysUntilStart: 0,
        },
        memberships: [
          {
            id: "ms-1",
            planId: "plan-1",
            planName: "Monthly",
            planPrice: 1500,
            currentDue: 500,
            durationDays: 30,
            startDate: "2026-12-01",
            endDate: "2026-12-31",
            status: "active",
            createdAt: "2026-12-01T00:00:00Z",
          },
        ],
        totalPaid: null,
        outstandingDues: 0,
        isBalanceKnown: false,
        financialReadError: true,
      })
    );

    expect(html).toContain("Financial records could not be verified");
    expect(html).toContain("Retry");
    expect(html).not.toContain('id="mp-pay-amount"');
    expect(html).not.toContain("Save payment");
  });

  it("blocks submission when target contract has unknown opening balance", () => {
    const html = renderToStaticMarkup(
      React.createElement(MemberProfileClient, {
        ...baseProps,
        activeMembership: {
          id: "ms-unk",
          planId: "plan-1",
          planName: "Imported Monthly",
          planPrice: 1500,
          durationDays: 30,
          startDate: "2026-12-01",
          endDate: "2026-12-31",
          status: "active",
          daysLeft: 2,
          isUpcoming: false,
          daysUntilStart: 0,
        },
        memberships: [
          {
            id: "ms-unk",
            planId: "plan-1",
            planName: "Imported Monthly",
            planPrice: 1500,
            currentDue: null,
            isImported: true,
            durationDays: 30,
            startDate: "2026-12-01",
            endDate: "2026-12-31",
            status: "active",
            createdAt: "2026-12-01T00:00:00Z",
          },
        ],
        totalPaid: 0,
        outstandingDues: 0,
        isBalanceKnown: false,
        financialReadError: false,
      })
    );

    expect(html).toContain("unconfirmed opening balance");
    expect(html).not.toContain('id="mp-pay-amount"');
    expect(html).not.toContain("Save payment");
  });

  it("allows collecting against a confirmed-due contract even when another contract has unknown balance", () => {
    const html = renderToStaticMarkup(
      React.createElement(MemberProfileClient, {
        ...baseProps,
        activeMembership: {
          id: "ms-due",
          planId: "plan-1",
          planName: "Current Monthly",
          planPrice: 1500,
          durationDays: 30,
          startDate: "2026-12-01",
          endDate: "2026-12-31",
          status: "active",
          daysLeft: 2,
          isUpcoming: false,
          daysUntilStart: 0,
        },
        memberships: [
          {
            id: "ms-unk",
            planId: "plan-1",
            planName: "Old Imported",
            planPrice: 1500,
            currentDue: null,
            isImported: true,
            durationDays: 30,
            startDate: "2026-10-01",
            endDate: "2026-10-31",
            status: "expired",
            createdAt: "2026-10-01T00:00:00Z",
          },
          {
            id: "ms-due",
            planId: "plan-1",
            planName: "Current Monthly",
            planPrice: 1500,
            currentDue: 750,
            durationDays: 30,
            startDate: "2026-12-01",
            endDate: "2026-12-31",
            status: "active",
            createdAt: "2026-12-01T00:00:00Z",
          },
        ],
        totalPaid: 750,
        outstandingDues: 750,
        isBalanceKnown: true,
        financialReadError: false,
      })
    );

    expect(html).toContain('id="mp-pay-amount"');
    expect(html).toContain('max="750"');
    expect(html).toContain("Save payment");
  });
});
