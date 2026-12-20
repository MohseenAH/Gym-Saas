import { z } from "zod";
import { getTodayIST } from "@/lib/utils";

// ============================================================================
// Offers & Promotional Discounts Validation Schemas
// ============================================================================

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDateString(value: string): boolean {
  if (!DATE_ONLY_REGEX.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

const optionalDateSchema = z
  .string()
  .trim()
  .refine(
    (val) => val === "" || isValidCalendarDateString(val),
    "Enter a valid calendar date (YYYY-MM-DD)"
  )
  .transform((val) => (val === "" ? null : val))
  .optional()
  .nullable();

const offerCoreFields = {
  gymId: z.string().uuid("Invalid gym ID"),
  title: z
    .string()
    .trim()
    .min(2, "Offer title must be at least 2 characters")
    .max(100, "Offer title too long"),
  discountType: z.enum(["percentage", "flat"], {
    message: "Select discount type (percentage or flat amount)",
  }),
  discountValue: z
    .number()
    .finite("Discount value must be a valid number")
    .positive("Discount value must be greater than 0")
    .max(1000000, "Discount value too large"),
  maxDiscountAmount: z
    .number()
    .finite("Maximum discount cap must be a valid number")
    .positive("Maximum discount cap must be greater than 0")
    .optional()
    .nullable(),
  applicablePlanIds: z.array(z.string()).default([]),
  applicableBranchIds: z.array(z.string()).default([]),
  targetAudience: z.enum(["all", "new_members", "renewals"]).default("all"),
  usageLimit: z.number().int().positive().optional().nullable(),
  validFrom: optionalDateSchema,
  validUntil: optionalDateSchema,
  isActive: z.boolean().default(true),
};

function validateOfferRules(
  data: {
    discountType: "percentage" | "flat";
    discountValue: number;
    validFrom?: string | null;
    validUntil?: string | null;
  },
  ctx: z.RefinementCtx
) {
  if (data.discountType === "percentage" && data.discountValue > 100) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["discountValue"],
      message: "Percentage discount cannot exceed 100%",
    });
  }
  if (data.validFrom && data.validUntil && data.validUntil < data.validFrom) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["validUntil"],
      message: "End date must be on or after the start date",
    });
  }
}

export const createOfferSchema = z
  .object(offerCoreFields)
  .superRefine(validateOfferRules);

export const updateOfferSchema = z
  .object({
    id: z.string().min(1, "Offer ID is required"),
    ...offerCoreFields,
  })
  .superRefine(validateOfferRules);

export const toggleOfferSchema = z.object({
  id: z.string().min(1, "Offer ID is required"),
  gymId: z.string().uuid("Invalid gym ID"),
  isActive: z.boolean(),
});

export const deleteOfferSchema = z.object({
  id: z.string().min(1, "Offer ID is required"),
  gymId: z.string().uuid("Invalid gym ID"),
});

export type CreateOfferInput = z.infer<typeof createOfferSchema>;
export type UpdateOfferInput = z.infer<typeof updateOfferSchema>;
export type ToggleOfferInput = z.infer<typeof toggleOfferSchema>;
export type DeleteOfferInput = z.infer<typeof deleteOfferSchema>;

// Offer data item representation
export interface OfferItem {
  id: string;
  gymId: string;
  title: string;
  discountType: "percentage" | "flat";
  discountValue: number;
  maxDiscountAmount?: number | null;
  applicablePlanIds: string[];
  applicablePlanNames?: string[];
  applicableBranchIds?: string[];
  applicableBranchNames?: string[];
  targetAudience?: "all" | "new_members" | "renewals";
  usageCount: number;
  usageLimit?: number | null;
  validFrom?: string | null;
  validUntil?: string | null;
  isActive: boolean;
  createdAt: string;
}

export function isOfferCurrentlyValid(
  offer?: OfferItem | null,
  todayIST: string = getTodayIST()
): boolean {
  if (!offer || !offer.isActive) return false;
  if (offer.validFrom && todayIST < offer.validFrom) return false;
  if (offer.validUntil && todayIST > offer.validUntil) return false;
  if (
    typeof offer.usageLimit === "number" &&
    offer.usageLimit > 0 &&
    offer.usageCount >= offer.usageLimit
  ) {
    return false;
  }
  return true;
}

/**
 * Calculates promotional savings preview from an offer.
 * NOTE: Offers remain promotional metadata and do not automatically modify member billing.
 */
export function calculateOfferDiscount(
  basePrice: number,
  offer?: OfferItem | null,
  todayIST: string = getTodayIST()
): {
  finalPrice: number;
  discountAmount: number;
  label: string;
} {
  if (!isOfferCurrentlyValid(offer, todayIST) || basePrice <= 0 || !offer) {
    return {
      finalPrice: basePrice,
      discountAmount: 0,
      label: "No Offer",
    };
  }

  let discount = 0;
  if (offer.discountType === "percentage") {
    const pct = Math.min(Math.max(offer.discountValue, 0), 100);
    discount = (basePrice * pct) / 100;
    if (offer.maxDiscountAmount && offer.maxDiscountAmount > 0) {
      discount = Math.min(discount, offer.maxDiscountAmount);
    }
  } else {
    discount = Math.max(offer.discountValue, 0);
  }

  discount = Math.min(discount, basePrice);
  const finalPrice = Math.max(0, basePrice - discount);

  const label =
    offer.discountType === "percentage"
      ? `${offer.title} -${offer.discountValue}%`
      : `${offer.title} -₹${offer.discountValue}`;

  return {
    finalPrice: Math.round(finalPrice * 100) / 100,
    discountAmount: Math.round(discount * 100) / 100,
    label,
  };
}
