/**
 * Official GymApra Company Contact Configuration
 *
 * Centralized contact information for sales, customer support, and general inquiries.
 * Reused across landing pages, footers, support sections, metadata, and communications.
 */

export const COMPANY_CONTACT = {
  name: "GymApra",
  phone: "+91 91564 13365",
  phoneInternational: "+919156413365",
  callUrl: "tel:+919156413365",
  whatsappUrl: "https://wa.me/919156413365",
  email: "support@gymapra.com",
  emailUrl: "mailto:support@gymapra.com",
} as const;

export const PUBLIC_CONTACT_NOTICE =
  "Please do not share member records until a protected transfer method has been arranged.";

export function buildSupportEnquiryText(topic: string): string {
  const cleanTopic = topic.trim() || "GymApra enquiry";
  return `Hi GymApra, I would like to enquire about ${cleanTopic}.`;
}

export function buildSupportWhatsAppUrl(
  topic?: string,
  customMessage?: string
): string {
  const custom = customMessage?.trim();
  if (custom) {
    return `${COMPANY_CONTACT.whatsappUrl}?text=${encodeURIComponent(custom)}`;
  }
  if (!topic || !topic.trim()) {
    return COMPANY_CONTACT.whatsappUrl;
  }
  return `${COMPANY_CONTACT.whatsappUrl}?text=${encodeURIComponent(
    buildSupportEnquiryText(topic)
  )}`;
}

export type CompanyContact = typeof COMPANY_CONTACT;
