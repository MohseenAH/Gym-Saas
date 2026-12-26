import { describe, it, expect } from "vitest";
import {
  resolveContractSelectionState,
  type RecordPaymentContractOption,
} from "@/components/payments/record-payment-modal";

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

    expect(state.hasPayableContract).toBe(false);
    expect(state.paidContracts).toHaveLength(2);
    expect(state.autoSelectedId).toBe("");
  });
});
