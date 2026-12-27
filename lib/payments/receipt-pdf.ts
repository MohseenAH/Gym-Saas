import { jsPDF } from "jspdf";

export interface ReceiptPdfInput {
  gymName: string;
  gymPhone?: string;
  branchName?: string;
  showBranch?: boolean;
  receiptNo: string;
  docLabel: string;
  statusLabel: string;
  issuedDate: string;
  amountLabel: string;
  amount: number;
  memberName: string;
  memberEmail?: string;
  memberPhone?: string;
  planName: string;
  membershipPeriodText?: string | null;
  methodLabel: string;
  utr?: string;
  hasOutstandingDues: boolean;
  duesAmount: number;
}

/**
 * Formats INR safely for jsPDF's built-in Helvetica font (which does not
 * contain the U+20B9 rupee glyph and would otherwise render it garbled).
 */
export function formatPdfCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `Rs. ${safe.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function getReceiptPdfFilename(receiptNo: string): string {
  const cleanCode = receiptNo
    .replace(/^#/, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `GymApra-Receipt-${cleanCode || "payment"}.pdf`;
}

export function buildReceiptPdf(input: ReceiptPdfInput): jsPDF {
  // A5 Portrait (148 x 210 mm) for crisp, compact mobile/desktop receipts
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a5",
  });

  const pageW = 148;
  const margin = 12;
  const contentW = pageW - margin * 2;
  let y = 14;

  // Outer card frame
  doc.setDrawColor(226, 232, 240);
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(margin - 3, 9, contentW + 6, 192, 3, 3, "FD");

  // Header accent bar
  doc.setFillColor(15, 23, 42);
  doc.rect(margin - 3, 9, contentW + 6, 2.2, "F");

  // Gym Name & Document Label
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(input.gymName || "GymApra Gym", margin, y + 4);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(input.docLabel.toUpperCase(), pageW - margin, y + 3, {
    align: "right",
  });

  y += 9;
  const visibleBranchName =
    input.showBranch === true ? input.branchName?.trim() || "" : "";
  const leftHeaderMeta = [visibleBranchName, input.gymPhone?.trim() || ""]
    .filter(Boolean)
    .join(" · ");
  if (leftHeaderMeta) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(leftHeaderMeta, margin, y);
  }
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Status: ${input.statusLabel}`, pageW - margin, y, {
    align: "right",
  });

  y += 6;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageW - margin, y);
  y += 6;

  // Receipt No & Issued Date
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text("Receipt No", margin, y);
  doc.text("Issued Date", pageW - margin, y, { align: "right" });

  y += 4.5;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(input.receiptNo, margin, y);
  doc.text(input.issuedDate, pageW - margin, y, { align: "right" });

  y += 8;

  // Prominent Amount Received Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentW, 24, 2.5, 2.5, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(input.amountLabel.toUpperCase(), pageW / 2, y + 7, {
    align: "center",
  });

  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42);
  doc.text(formatPdfCurrency(input.amount), pageW / 2, y + 17.5, {
    align: "center",
  });

  y += 32;

  // Details helper
  const drawRow = (label: string, value: string, valueColor?: [number, number, number]) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(label, margin, y);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.8);
    if (valueColor) {
      doc.setTextColor(valueColor[0], valueColor[1], valueColor[2]);
    } else {
      doc.setTextColor(15, 23, 42);
    }
    const maxValW = contentW * 0.62;
    const lines = doc.splitTextToSize(value, maxValW) as string[];
    doc.text(lines[0] || "-", pageW - margin, y, { align: "right" });
    y += 6.2;
    if (lines.length > 1) {
      doc.text(lines[1], pageW - margin, y - 1.5, { align: "right" });
      y += 4.2;
    }
  };

  // Member Section
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text("MEMBER DETAILS", margin, y);
  y += 5.5;

  drawRow("Member", input.memberName || "-");
  if (input.memberPhone) drawRow("Phone", input.memberPhone);
  if (input.memberEmail) drawRow("Email", input.memberEmail);

  y += 2;
  doc.setDrawColor(241, 245, 249);
  doc.line(margin, y, pageW - margin, y);
  y += 6;

  // Payment Breakdown Section
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text("PAYMENT BREAKDOWN", margin, y);
  y += 5.5;

  drawRow("Membership Plan", input.planName || "Gym Membership");
  if (input.membershipPeriodText) {
    drawRow("Validity", input.membershipPeriodText);
  }
  drawRow("Payment Mode", input.methodLabel);
  if (input.utr) drawRow("Transaction Ref", input.utr);
  drawRow("Amount Paid", formatPdfCurrency(input.amount));

  if (input.hasOutstandingDues) {
    const isSettled = input.duesAmount <= 0;
    drawRow(
      "Current Balance",
      isSettled
        ? "Settled (Rs. 0.00)"
        : `${formatPdfCurrency(input.duesAmount)} due`,
      isSettled ? [21, 128, 61] : [180, 83, 9]
    );
  }

  // Footer anchored cleanly near bottom of card
  const footerY = 186;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, footerY - 6, pageW - margin, footerY - 6);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text("Thank you for your payment", pageW / 2, footerY, {
    align: "center",
  });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    "Thank you for your payment · Powered by GymApra",
    pageW / 2,
    footerY + 5.5,
    { align: "center" }
  );

  return doc;
}

export function downloadReceiptPdf(input: ReceiptPdfInput): void {
  const doc = buildReceiptPdf(input);
  doc.save(getReceiptPdfFilename(input.receiptNo));
}
