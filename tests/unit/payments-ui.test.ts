import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PaymentsLedgerClient } from "@/components/payments/payments-ledger-client";
import { ReceiptModal } from "@/components/payments/receipt-modal";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/actions/payments", () => ({
  verifyPaymentAction: vi.fn(),
  rejectPaymentAction: vi.fn(),
  recordPaymentAction: vi.fn(),
}));

vi.mock("react-dom", async () => {
  const actual = await vi.importActual<typeof import("react-dom")>("react-dom");
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

describe("Module 3 — Payments & Receipts Option B UI", () => {
  it("withholds unavailable ledger summaries, charts and empty history while keeping payment entry", () => {
    const html = renderToStaticMarkup(createElement(PaymentsLedgerClient, {
      gymId: "gym-1", gymName: "Gym", todayStr: "2026-12-24",
      branches: [{ id: "b-1", name: "Main" }], members: [], payments: null,
    }));
    expect(html).toContain("Record payment");
    expect(html).not.toMatch(/Total collected|Collection trend|Collection methods|No payments found|₹0/);
  });

  it("renders Option B KPIs, Collection trend, Collection methods donut, and hides internal member codes", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentsLedgerClient, {
        gymId: "gym-1",
        gymName: "Iron Foundry Gym",
        todayStr: "2026-12-24",
        branches: [{ id: "b-1", name: "Main Branch" }],
        members: [
          {
            id: "mem-11112222-3333",
            fullName: "Rohan Patil",
            phone: "9876543210",
            branchId: "b-1",
          },
        ],
        payments: [
          {
            id: "pay-11112222-3333",
            memberId: "mem-11112222-3333",
            memberName: "Rohan Patil",
            memberPhone: "9876543210",
            branchName: "Main Branch",
            planName: "Quarterly Plan",
            amount: 4500,
            paymentMethod: "upi",
            paymentStatus: "paid",
            paymentDate: "2026-12-10",
            recordedByName: "Mohsin Khan",
            recordedByRole: "owner",
          },
        ],
      })
    );

    expect(html).toContain("Payments");
    expect(html).toContain("Total collected");
    expect(html).toContain("4,500");
    expect(html).toContain("Collection trend");
    expect(html).toContain("Collection methods");
    expect(html).toContain("Payment history");
    expect(html).toContain("Rohan Patil");
    expect(html).toContain("Mohsin Khan");
    expect(html).toContain("Record payment");

    // No visible internal member ID hash
    expect(html).not.toContain("#MEM-1111");
  });

  it("ReceiptModal displays gym branding, membership validity, attribution, and avoids redundant member ID or duplicate Amount box", () => {
    if (typeof globalThis.document === "undefined") {
      (globalThis as unknown as { document: Record<string, unknown> }).document = {
        body: { style: { overflow: "" } },
      };
    }

    const html = renderToStaticMarkup(
      createElement(ReceiptModal, {
        isOpen: true,
        onClose: vi.fn(),
        receipt: {
          id: "rec-99887766",
          gymName: "Iron Foundry Gym",
          branchName: "Main Branch",
          memberId: "mem-11223344",
          memberName: "Rohan Patil",
          memberPhone: "9876543210",
          planName: "Quarterly Plan",
          membershipStartDate: "2026-12-01",
          membershipEndDate: "2027-02-28",
          amount: 4500,
          paymentMethod: "upi",
          paymentStatus: "paid",
          paymentDate: "2026-12-10",
          recordedByName: "Mohsin Khan",
          recordedByRole: "owner",
          recordedAt: "2026-12-10T09:30:00Z",
        },
      })
    );

    expect(html).toContain("Iron Foundry Gym");
    expect(html).toContain("Rohan Patil");
    expect(html).toContain("Quarterly Plan");
    expect(html).toContain("Total Amount Paid");
    expect(html).toContain("Recorded by");
    expect(html).toContain("Mohsin Khan");
    expect(html).not.toContain("Member ID:");
  });
});
