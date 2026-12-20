"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { getTodayIST } from "@/lib/utils";
import { createOfferSchema, updateOfferSchema, toggleOfferSchema, deleteOfferSchema } from "@/lib/validations/offers";

export async function saveOfferAction(operation: "create" | "edit" | "toggle" | "remove", input: unknown) {
  try {
    const remove = operation === "remove";
    const toggle = operation === "toggle";
    const create = operation === "create";
    if (!remove && !toggle && !create && operation !== "edit") throw new Error();
    const offer = (remove ? deleteOfferSchema : toggle ? toggleOfferSchema : create ? createOfferSchema : updateOfferSchema).parse(input);
    const context = await getAuthorizedActionContext({ gymId: offer.gymId, capability: "plans:manage" });
    if (context.role !== "owner" && context.role !== "partner") {
      return { success: false, error: "Only owners and partners can manage promotions." };
    }
    const db = await createClient();
    const fields: Record<string, unknown> = "isActive" in offer ? { is_active: offer.isActive } : { removed: true };
    if ("title" in offer) {
      if (create && offer.validUntil && offer.validUntil < getTodayIST()) {
        return { success: false, error: "The promotion has expired." };
      }
      const ids = z.array(z.string().uuid());
      if (ids.parse(offer.applicableBranchIds).some(id => !context.branchIds.includes(id))) {
        return { success: false, error: "Invalid branch selection." };
      }
      // The database checks each plan against this gym and the chosen branches.
      Object.assign(fields, {
        title: offer.title, discount_type: offer.discountType, discount_value: offer.discountValue,
        max_discount_amount: offer.maxDiscountAmount ?? null,
        applicable_plan_ids: ids.parse(offer.applicablePlanIds),
        applicable_branch_ids: offer.applicableBranchIds,
        target_audience: offer.targetAudience, usage_limit: offer.usageLimit ?? null,
        valid_from: offer.validFrom || null, valid_until: offer.validUntil || null,
      });
    }
    const query = create
      ? db.from("offers").insert({ ...fields, gym_id: offer.gymId })
      : db.from("offers").update(fields).eq("gym_id", offer.gymId)
          .eq("id", z.string().uuid().parse("id" in offer ? offer.id : null));
    const { data, error } = await query.select("id").single();
    if (error || !data) return { success: false, error: "Unable to save offer. Check branch and plan eligibility." };
    revalidatePath("/app/" + offer.gymId + "/memberships");
    return { success: true };
  } catch {
    return { success: false, error: "Offer details or permissions could not be verified." };
  }
}
