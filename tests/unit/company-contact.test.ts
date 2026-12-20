import { describe, it, expect } from "vitest";
import {
  COMPANY_CONTACT,
  PUBLIC_CONTACT_NOTICE,
  buildSupportEnquiryText,
  buildSupportWhatsAppUrl,
} from "@/lib/config/company";
import { normalizeIndianPhone } from "@/lib/utils";

describe("Official GymApra Company Contact Standardization", () => {
  it("matches the official company contact numbers and link formats", () => {
    expect(COMPANY_CONTACT.name).toBe("GymApra");
    expect(COMPANY_CONTACT.phone).toBe("+91 91564 13365");
    expect(COMPANY_CONTACT.phoneInternational).toBe("+919156413365");
    expect(COMPANY_CONTACT.callUrl).toBe("tel:+919156413365");
    expect(COMPANY_CONTACT.whatsappUrl).toBe("https://wa.me/919156413365");
    expect(COMPANY_CONTACT.email).toBe("support@gymapra.com");
    expect(COMPANY_CONTACT.emailUrl).toBe("mailto:support@gymapra.com");
  });

  it("passes standard Indian phone normalization", () => {
    const normalized = normalizeIndianPhone(COMPANY_CONTACT.phone);
    expect(normalized.isValid).toBe(true);
    expect(normalized.phone).toBe("9156413365");
  });

  it("call link format matches tel: prefix with international number", () => {
    expect(COMPANY_CONTACT.callUrl).toBe(`tel:${COMPANY_CONTACT.phoneInternational}`);
  });

  it("whatsapp link matches wa.me with international digits", () => {
    const digitsOnly = COMPANY_CONTACT.phoneInternational.replace("+", "");
    expect(COMPANY_CONTACT.whatsappUrl).toBe(`https://wa.me/${digitsOnly}`);
  });

  it("builds URL-encoded WhatsApp support enquiries and exposes public contact notice", () => {
    expect(PUBLIC_CONTACT_NOTICE).toContain("protected transfer");
    expect(buildSupportEnquiryText("Quick Migration")).toContain(
      "Quick Migration"
    );
    expect(buildSupportWhatsAppUrl()).toBe(COMPANY_CONTACT.whatsappUrl);
    expect(buildSupportWhatsAppUrl("Meta Ads Management")).toBe(
      `${COMPANY_CONTACT.whatsappUrl}?text=${encodeURIComponent(
        "Hi GymApra, I would like to enquire about Meta Ads Management."
      )}`
    );
    expect(
      buildSupportWhatsAppUrl(
        "Meta Ads Management",
        "Hi GymApra, I'm interested in Meta Ads Management for my gym. I'd like to discuss my requirements and budget."
      )
    ).toBe(
      `${COMPANY_CONTACT.whatsappUrl}?text=${encodeURIComponent(
        "Hi GymApra, I'm interested in Meta Ads Management for my gym. I'd like to discuss my requirements and budget."
      )}`
    );
  });
});
