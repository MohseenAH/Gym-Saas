import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as BrandIcons from "@/components/ui/brand-icons";
import { WhatsAppIcon } from "@/components/ui/brand-icons";

const ROOT = path.resolve(__dirname, "..", "..");

function readSource(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

describe("UI-ICON-02: Shared Brand & Standardized Icon System", () => {
  it("renders WhatsAppIcon with standard viewBox, currentColor, a11y attributes, shrink-0 protection, and custom sizing", () => {
    const htmlDefault = renderToStaticMarkup(React.createElement(WhatsAppIcon));
    expect(htmlDefault).toContain('viewBox="0 0 24 24"');
    expect(htmlDefault).toContain('fill="currentColor"');
    expect(htmlDefault).toContain('aria-hidden="true"');
    expect(htmlDefault).toContain('focusable="false"');
    expect(htmlDefault).toContain("shrink-0");
    expect(htmlDefault).toContain("w-4 h-4");

    const htmlCustom = renderToStaticMarkup(
      React.createElement(WhatsAppIcon, { size: 20, className: "w-5 h-5" })
    );
    expect(htmlCustom).toContain('width="20"');
    expect(htmlCustom).toContain('height="20"');
    expect(htmlCustom).toContain("w-5 h-5");
    expect(htmlCustom).toContain("shrink-0");
    expect(htmlCustom).not.toContain("w-4 h-4");
  });

  it("removes orphaned GmailIcon export from shared brand-icons module", () => {
    expect("GmailIcon" in BrandIcons).toBe(false);
  });

  it("uses WhatsAppIcon instead of generic MessageSquare/MessageCircle on WhatsApp actions", () => {
    const targets = [
      "components/landing/landing-chrome.tsx",
      "components/dashboard/dashboard-view-client.tsx",
      "components/members/bulk-import-modal.tsx",
      "components/ui/expandable-member-card.tsx",
    ];
    for (const relPath of targets) {
      const src = readSource(relPath);
      expect(src).toContain("WhatsAppIcon");
      expect(src).not.toMatch(/<(MessageSquare|MessageCircle)\b[^>]*>/);
    }
  });

  it("avoids low-contrast #25D366 hardcoded text/background classes across components", () => {
    const targets = [
      "components/branches/branch-form-dialog.tsx",
      "components/staff/invite-staff-modal.tsx",
      "components/payments/payments-ledger-client.tsx",
      "components/payments/receipt-modal.tsx",
      "components/settings/settings-view-client.tsx",
      "components/reports/reports-view-client.tsx",
      "components/dashboard/expiring-soon-alerts.tsx",
      "components/payments/record-payment-modal.tsx",
    ];
    for (const relPath of targets) {
      const src = readSource(relPath);
      expect(src).not.toMatch(/(?:text|bg|border)-\[#25D366\]/i);
    }
  });

  it("uses crisp Lucide icons instead of emoji role badges in workspace switcher", () => {
    const src = readSource("app/select-workspace/page.tsx");
    expect(src).not.toContain("👑");
    expect(src).not.toContain("👤");
    expect(src).toContain("ShieldCheck");
    expect(src).toContain("User");
  });
});
