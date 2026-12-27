import { describe, it, expect } from "vitest";
import {
  formatPdfCurrency,
  getReceiptPdfFilename,
  buildReceiptPdf,
} from "@/lib/payments/receipt-pdf";

describe("Receipt PDF generator", () => {
  it("formats INR safely as Rs. for built-in Helvetica", () => {
    expect(formatPdfCurrency(4500)).toBe("Rs. 4,500.00");
    expect(formatPdfCurrency(123456.5)).toBe("Rs. 1,23,456.50");
    expect(formatPdfCurrency(0)).toBe("Rs. 0.00");
    expect(formatPdfCurrency(Number.NaN)).toBe("Rs. 0.00");
  });

  it("builds a clean downloadable PDF filename", () => {
    expect(getReceiptPdfFilename("#RCPT-2026-01")).toBe(
      "GymApra-Receipt-RCPT-2026-01.pdf"
    );
    expect(getReceiptPdfFilename("  #AB/12 CD  ")).toBe(
      "GymApra-Receipt-AB-12-CD.pdf"
    );
    expect(getReceiptPdfFilename("#")).toBe("GymApra-Receipt-payment.pdf");
  });

  it("generates a valid non-empty A5 PDF document with receipt data", () => {
    const doc = buildReceiptPdf({
      gymName: "Apex Fitness",
      gymPhone: "+91 98765 43210",
      receiptNo: "#RCPT-1042",
      docLabel: "PAYMENT RECEIPT",
      statusLabel: "Payment Received",
      issuedDate: "27 Dec 2026, 10:15 AM",
      amountLabel: "Amount Received",
      amount: 4500,
      memberName: "Aarav Sharma",
      memberEmail: "aarav@example.com",
      memberPhone: "9876543210",
      planName: "Quarterly Pro",
      membershipPeriodText: "27 Dec 2026 – 26 Mar 2027",
      methodLabel: "UPI",
      utr: "UTR123456789",
      hasOutstandingDues: true,
      duesAmount: 0,
    });

    const output = doc.output("arraybuffer");
    expect(output.byteLength).toBeGreaterThan(500);
    const header = new TextDecoder().decode(new Uint8Array(output.slice(0, 5)));
    expect(header).toBe("%PDF-");
  });
});
