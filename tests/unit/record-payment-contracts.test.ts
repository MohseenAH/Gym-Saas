import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/ui/responsive-dialog", () => ({
  ResponsiveDialog: ({
    isOpen,
    children,
    footer,
  }: {
    isOpen: boolean;
    children: React.ReactNode;
    footer?: React.ReactNode;
  }) =>
    isOpen
      ? React.createElement(
          "div",
          { "data-testid": "mock-dialog" },
          children,
          React.createElement("footer", null, footer)
        )
      : null,
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

import {
  RecordPaymentModal,
  resolveContractSelectionState,
  type RecordPaymentContractOption,
} from "@/components/payments/record-payment-modal";
import { isMembershipEligibleForRenewalHandoff } from "@/components/memberships/memberships-client";
import {
  buildPaymentsReturnTo,
  validatePaymentsReturnTo,
} from "@/lib/navigation/payments-return-to";

const makeContract = (
  overrides: Partial<RecordPaymentContractOption> = {}
): RecordPaymentContractOption => ({
  id: "ms-1",
  planName: "Monthly Standard",
  startDate: "2026-12-01",
  endDate: "2026-12-30",
  status: "active",
  isImported: false,
  currentDue: 1000,
  isBalanceKnown: true,
  ...overrides,
});

describe("RecordPaymentModal — Multi-contract selection rules", () => {
  it("auto-selects the single unpaid contract when another contract is fully paid", () => {
    const state = resolveContractSelectionState([
      makeContract({ id: "ms-unpaid", currentDue: 1000, isBalanceKnown: true }),
      makeContract({ id: "ms-paid", currentDue: 0, isBalanceKnown: true }),
    ]);

    expect(state.unpaidKnownContracts.map((c) => c.id)).toEqual(["ms-unpaid"]);
    expect(state.paidContracts.map((c) => c.id)).toEqual(["ms-paid"]);
    expect(state.autoSelectedId).toBe("ms-unpaid");
    expect(state.requiresExplicitChoice).toBe(false);
    expect(state.hasPayableContract).toBe(true);
  });

  it("requires explicit choice when multiple contracts have known dues", () => {
    const state = resolveContractSelectionState([
      makeContract({ id: "ms-due-1", currentDue: 500 }),
      makeContract({ id: "ms-due-2", currentDue: 1000 }),
    ]);

    expect(state.unpaidKnownContracts).toHaveLength(2);
    expect(state.autoSelectedId).toBe("");
    expect(state.requiresExplicitChoice).toBe(true);
    expect(state.hasPayableContract).toBe(true);
  });

  it("keeps unknown-balance imported contracts visible and never treats them as zero or payable", () => {
    const state = resolveContractSelectionState([
      makeContract({
        id: "ms-unknown",
        isImported: true,
        currentDue: null,
        isBalanceKnown: false,
      }),
    ]);

    expect(state.unknownBalanceContracts.map((c) => c.id)).toEqual(["ms-unknown"]);
    expect(state.paidContracts).toHaveLength(0);
    expect(state.unpaidKnownContracts).toHaveLength(0);
    expect(state.hasPayableContract).toBe(false);
    expect(state.autoSelectedId).toBe("");
  });

  it("auto-selects the sole confirmed unpaid contract alongside unknown-balance and paid contracts", () => {
    const state = resolveContractSelectionState([
      makeContract({ id: "ms-unknown", isImported: true, currentDue: null, isBalanceKnown: false }),
      makeContract({ id: "ms-paid", currentDue: 0, isBalanceKnown: true }),
      makeContract({ id: "ms-due", currentDue: 750, isBalanceKnown: true }),
    ]);

    expect(state.autoSelectedId).toBe("ms-due");
    expect(state.unknownBalanceContracts).toHaveLength(1);
    expect(state.paidContracts).toHaveLength(1);
    expect(state.hasPayableContract).toBe(true);
  });

  it("reports non-payable when all contracts are fully paid", () => {
    const state = resolveContractSelectionState([
      makeContract({ id: "ms-1", currentDue: 0 }),
      makeContract({ id: "ms-2", currentDue: 0 }),
    ]);

    expect(state.kind).toBe("all_paid");
    expect(state.hasPayableContract).toBe(false);
    expect(state.paidContracts).toHaveLength(2);
    expect(state.autoSelectedId).toBe("");
  });

  it("distinguishes unavailable contract metadata from confirmed zero contracts", () => {
    const unavailable = resolveContractSelectionState(undefined);
    expect(unavailable.kind).toBe("unavailable");
    expect(unavailable.hasPayableContract).toBe(false);
    expect(unavailable.autoSelectedId).toBe("");

    const noContracts = resolveContractSelectionState([]);
    expect(noContracts.kind).toBe("no_contracts");
    expect(noContracts.hasPayableContract).toBe(false);
    expect(noContracts.autoSelectedId).toBe("");
  });

  it("reports unknown_only when only imported unknown-balance contracts exist", () => {
    const state = resolveContractSelectionState([
      makeContract({
        id: "ms-unknown",
        isImported: true,
        currentDue: null,
        isBalanceKnown: false,
      }),
    ]);

    expect(state.kind).toBe("unknown_only");
    expect(state.hasPayableContract).toBe(false);
  });

  it("reports has_payable when at least one unpaid contract exists", () => {
    const state = resolveContractSelectionState([
      makeContract({ id: "ms-due", currentDue: 500 }),
    ]);

    expect(state.kind).toBe("has_payable");
    expect(state.hasPayableContract).toBe(true);
  });
});

describe("Payments returnTo validation & construction", () => {
  const gymId = "gym-123";

  it("accepts exact Payments path with optional query parameters", () => {
    expect(validatePaymentsReturnTo(`/app/${gymId}/payments`, gymId)).toBe(
      `/app/${gymId}/payments`
    );
    expect(
      validatePaymentsReturnTo(`/app/${gymId}/payments?branchId=b1&view=live`, gymId)
    ).toBe(`/app/${gymId}/payments?branchId=b1&view=live`);
  });

  it("rejects open redirects, traversal, schemes, cross-gym, and non-payments paths", () => {
    const invalid = [
      "",
      null,
      undefined,
      "https://evil.com/app/gym-123/payments",
      "//evil.com/app/gym-123/payments",
      "javascript:alert(1)",
      "data:text/html,<script>",
      "/app/other-gym/payments",
      `/app/${gymId}/members`,
      `/app/${gymId}/payments/../settings`,
      `/app/${gymId}/payments%2f..%2fsettings`,
      `%2f%2fevil.com`,
      `/app/${gymId}/payments%2e%2e`,
      `/app/${gymId}\\payments`,
      `/app/${gymId}/payments\nfoo`,
    ];

    for (const candidate of invalid) {
      expect(validatePaymentsReturnTo(candidate, gymId)).toBeNull();
    }
  });

  it("builds returnTo with only allowlisted query parameters", () => {
    const sp = new URLSearchParams({
      branchId: "branch-1",
      memberId: "member-9",
      view: "live",
      evil: "https://evil.com",
      action: "assign",
    });

    expect(buildPaymentsReturnTo({ gymId, searchParams: sp })).toBe(
      `/app/${gymId}/payments?branchId=branch-1&memberId=member-9&view=live`
    );
    expect(buildPaymentsReturnTo({ gymId })).toBe(`/app/${gymId}/payments`);
  });
});

describe("GYM-UI-05 — Five-state workflow precedence & destination eligibility", () => {
  const todayIST = "2026-12-28";

  it("State 1: classifies expired fully paid contract and selects latest expired contract", () => {
    const state = resolveContractSelectionState(
      [
        makeContract({
          id: "ms-old",
          startDate: "2026-09-01",
          endDate: "2026-09-30",
          status: "expired",
          currentDue: 0,
        }),
        makeContract({
          id: "ms-latest-expired",
          startDate: "2026-11-01",
          endDate: "2026-11-30",
          status: "active",
          currentDue: 0,
        }),
      ],
      todayIST
    );

    expect(state.workflowKind).toBe("expired_paid");
    expect(state.suggestedRenewalContract?.id).toBe("ms-latest-expired");
    expect(state.confirmedTotalBalance).toBe(0);
    expect(state.hasPayableContract).toBe(false);
  });

  it("State 2: classifies expiring-soon (<= 7 days IST) fully paid contract", () => {
    const state = resolveContractSelectionState(
      [
        makeContract({
          id: "ms-expiring",
          startDate: "2026-12-01",
          endDate: "2027-01-02",
          status: "active",
          currentDue: 0,
        }),
      ],
      todayIST
    );

    expect(state.workflowKind).toBe("expiring_paid");
    expect(state.suggestedRenewalContract?.id).toBe("ms-expiring");
    expect(state.confirmedTotalBalance).toBe(0);
    expect(state.hasPayableContract).toBe(false);
  });

  it("State 3: classifies unassigned member (confirmed zero contracts)", () => {
    const state = resolveContractSelectionState([], todayIST);
    expect(state.workflowKind).toBe("unassigned");
    expect(state.suggestedRenewalContract).toBeNull();
    expect(state.confirmedTotalBalance).toBe(0);
  });

  it("State 4: classifies active paid, upcoming-stacked paid, and frozen-only paid as active_paid with ₹0", () => {
    const active = resolveContractSelectionState(
      [
        makeContract({
          id: "ms-old-exp",
          startDate: "2026-10-01",
          endDate: "2026-10-31",
          status: "expired",
          currentDue: 0,
        }),
        makeContract({
          id: "ms-active",
          startDate: "2026-12-01",
          endDate: "2027-01-31",
          status: "active",
          currentDue: 0,
        }),
      ],
      todayIST
    );
    expect(active.workflowKind).toBe("active_paid");
    expect(active.confirmedTotalBalance).toBe(0);

    const stacked = resolveContractSelectionState(
      [
        makeContract({
          id: "ms-expiring",
          startDate: "2026-12-01",
          endDate: "2026-12-30",
          status: "active",
          currentDue: 0,
        }),
        makeContract({
          id: "ms-upcoming",
          startDate: "2026-12-31",
          endDate: "2027-01-30",
          status: "active",
          currentDue: 0,
        }),
      ],
      todayIST
    );
    expect(stacked.workflowKind).toBe("active_paid");

    const frozen = resolveContractSelectionState(
      [
        makeContract({
          id: "ms-frozen",
          startDate: "2026-12-01",
          endDate: "2027-01-15",
          status: "frozen",
          currentDue: 0,
        }),
      ],
      todayIST
    );
    expect(frozen.workflowKind).toBe("active_paid");
  });

  it("State 5: outstanding confirmed dues take precedence over expired or expiring status", () => {
    const expiredWithDue = resolveContractSelectionState(
      [
        makeContract({
          id: "ms-exp-due",
          startDate: "2026-11-01",
          endDate: "2026-11-30",
          status: "expired",
          currentDue: 500,
        }),
      ],
      todayIST
    );
    expect(expiredWithDue.workflowKind).toBe("outstanding_dues");
    expect(expiredWithDue.autoSelectedId).toBe("ms-exp-due");
    expect(expiredWithDue.hasPayableContract).toBe(true);

    const expiringWithDue = resolveContractSelectionState(
      [
        makeContract({
          id: "ms-expiring-due",
          startDate: "2026-12-01",
          endDate: "2026-12-31",
          status: "active",
          currentDue: 300,
        }),
      ],
      todayIST
    );
    expect(expiringWithDue.workflowKind).toBe("outstanding_dues");
    expect(expiringWithDue.autoSelectedId).toBe("ms-expiring-due");
  });

  it("preserves unknown_balance_only even alongside expired paid contracts and never claims zero", () => {
    const state = resolveContractSelectionState(
      [
        makeContract({
          id: "ms-expired-paid",
          startDate: "2026-10-01",
          endDate: "2026-10-31",
          status: "expired",
          currentDue: 0,
        }),
        makeContract({
          id: "ms-unknown",
          isImported: true,
          currentDue: null,
          isBalanceKnown: false,
        }),
      ],
      todayIST
    );

    expect(state.workflowKind).toBe("unknown_balance_only");
    expect(state.confirmedTotalBalance).toBeNull();
    expect(state.suggestedRenewalContract).toBeNull();
    expect(state.hasPayableContract).toBe(false);
  });

  it("keeps dues collectible alongside an unknown-balance contract", () => {
    const state = resolveContractSelectionState(
      [
        makeContract({
          id: "ms-unknown",
          isImported: true,
          currentDue: null,
          isBalanceKnown: false,
        }),
        makeContract({
          id: "ms-due",
          startDate: "2026-12-01",
          endDate: "2026-12-31",
          status: "active",
          currentDue: 900,
        }),
      ],
      todayIST
    );

    expect(state.workflowKind).toBe("outstanding_dues");
    expect(state.autoSelectedId).toBe("ms-due");
    expect(state.unknownBalanceContracts).toHaveLength(1);
    expect(state.confirmedTotalBalance).toBeNull();
  });

  it("enforces destination-side renewal handoff eligibility", () => {
    expect(
      isMembershipEligibleForRenewalHandoff({
        status: "expired",
        isUpcoming: false,
        isExpiringSoon: false,
      })
    ).toBe(true);
    expect(
      isMembershipEligibleForRenewalHandoff({
        status: "active",
        isUpcoming: false,
        isExpiringSoon: true,
      })
    ).toBe(true);
    expect(
      isMembershipEligibleForRenewalHandoff({
        status: "active",
        isUpcoming: false,
        isExpiringSoon: false,
      })
    ).toBe(false);
    expect(
      isMembershipEligibleForRenewalHandoff({
        status: "active",
        isUpcoming: true,
        isExpiringSoon: false,
      })
    ).toBe(false);
    expect(
      isMembershipEligibleForRenewalHandoff({
        status: "frozen",
        isUpcoming: false,
        isExpiringSoon: false,
      })
    ).toBe(false);
    expect(
      isMembershipEligibleForRenewalHandoff({
        status: "cancelled",
        isUpcoming: false,
        isExpiringSoon: false,
      })
    ).toBe(false);
  });

  it("renders exact five-state notices, hides irrelevant fields when blocked, and gates handoff CTAs by permission", () => {
    const baseProps = {
      gymId: "gym-1",
      branches: [{ id: "b-1", name: "Main Branch" }],
      controlledOpen: true,
      onControlledClose: () => {},
      hideTrigger: true,
      todayIST,
    };

    const renderMember = (
      fullName: string,
      contracts: RecordPaymentContractOption[] | undefined,
      overrides: Partial<React.ComponentProps<typeof RecordPaymentModal>> = {}
    ) =>
      renderToStaticMarkup(
        React.createElement(RecordPaymentModal, {
          ...baseProps,
          members: [
            {
              id: "m-1",
              fullName,
              phone: "9876543210",
              branchId: "b-1",
              contracts,
            },
          ],
          canAssignMembership: true,
          canRenewMembership: true,
          assignReturnTo: "/app/gym-1/payments",
          ...overrides,
        })
      );

    // State 1 — Expired paid
    const s1 = renderMember("Priya Venkatasubramanian", [
      makeContract({
        id: "ms-exp",
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        status: "expired",
        currentDue: 0,
      }),
    ]);
    expect(s1).toContain("Priya Venkatasubramanian&#x27;s previous membership has expired and is fully paid.");
    expect(s1).toContain("Renew membership for Priya Venkatasubramanian");
    expect(s1).not.toContain('id="record-payment-amount"');

    // State 1 without permission (or non-Payments caller) hides CTA
    const s1NoPerm = renderMember(
      "Priya Nair",
      [
        makeContract({
          id: "ms-exp",
          startDate: "2026-11-01",
          endDate: "2026-11-30",
          status: "expired",
          currentDue: 0,
        }),
      ],
      { canRenewMembership: false, assignReturnTo: undefined }
    );
    expect(s1NoPerm).toContain("Priya Nair&#x27;s previous membership has expired and is fully paid.");
    expect(s1NoPerm).not.toContain("Renew membership for");

    // State 2 — Expiring soon paid
    const s2 = renderMember("Arjun Sharma", [
      makeContract({
        id: "ms-soon",
        startDate: "2026-12-01",
        endDate: "2027-01-01",
        status: "active",
        currentDue: 0,
      }),
    ]);
    expect(s2).toContain("Arjun Sharma&#x27;s current membership is fully paid and is expiring soon.");
    expect(s2).toContain("Renew membership for Arjun Sharma");
    expect(s2).not.toContain('id="record-payment-amount"');

    // State 3 — Unassigned
    const s3 = renderMember("Meera Patel", []);
    expect(s3).toContain("Meera Patel doesn&#x27;t have a membership plan yet.");
    expect(s3).toContain("Assign membership to Meera Patel");
    expect(s3).not.toContain('id="record-payment-amount"');

    // State 4 — Active fully paid
    const s4 = renderMember("Rohan Verma", [
      makeContract({
        id: "ms-active",
        startDate: "2026-12-01",
        endDate: "2027-02-28",
        status: "active",
        currentDue: 0,
      }),
    ]);
    expect(s4).toContain("All recorded contracts for this member are fully paid.");
    expect(s4).toContain("₹0");
    expect(s4).not.toContain('id="record-payment-amount"');
    expect(s4).not.toContain("Renew membership for");
    expect(s4).not.toContain("Assign membership to");

    // State 5 — Outstanding dues (even on expired contract!)
    const s5 = renderMember("Vikram Rao", [
      makeContract({
        id: "ms-due",
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        status: "expired",
        currentDue: 1200,
      }),
    ]);
    expect(s5).toContain('id="record-payment-amount"');
    expect(s5).toContain('id="record-payment-date"');
    expect(s5).not.toContain("Renew membership for");

    // Exceptional — Unknown balance only (never says fully paid)
    const sUnknown = renderMember("Kiran Joshi", [
      makeContract({
        id: "ms-unk",
        isImported: true,
        currentDue: null,
        isBalanceKnown: false,
      }),
    ]);
    expect(sUnknown).toContain("unknown opening balance");
    expect(sUnknown).not.toContain("fully paid");
    expect(sUnknown).not.toContain('id="record-payment-amount"');
    expect(sUnknown).not.toContain("Renew membership for");

    // Unavailable — never says fully paid or unassigned, and blocks blind submission
    const sUnavail = renderMember("Dev Kumar", undefined);
    expect(sUnavail).toContain("Contract balance data is unavailable");
    expect(sUnavail).not.toContain("fully paid");
    expect(sUnavail).not.toContain("doesn&#x27;t have a membership plan yet");
    expect(sUnavail).not.toContain('id="record-payment-amount"');

    // Error read state — blocks submission, shows Retry, never claims fully paid even if stale rows exist
    const sError = renderMember(
      "Dev Kumar",
      [makeContract({ id: "stale", currentDue: 0, status: "active" })],
      { contractsReadState: "error" }
    );
    expect(sError).toContain("Unable to load membership contract balances");
    expect(sError).toContain("Retry");
    expect(sError).not.toContain("fully paid");
    expect(sError).not.toContain('id="record-payment-amount"');

    // Restricted role (!canViewLedger) — blocks blind membershipId:null submission
    const sRestricted = renderMember("Staff View Member", undefined, {
      contractsReadState: "restricted",
    });
    expect(sRestricted).toContain("requires Manager, Partner, or Owner access");
    expect(sRestricted).not.toContain("fully paid");
    expect(sRestricted).not.toContain('id="record-payment-amount"');

    // Loading state — blocks submission and shows loading indicator
    const sLoading = renderMember("Loading Member", undefined, {
      contractsReadState: "loading",
    });
    expect(sLoading).toContain("Loading membership contract balances");
    expect(sLoading).not.toContain("fully paid");
    expect(sLoading).not.toContain('id="record-payment-amount"');
  });
});
