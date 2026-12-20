"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import {
  createNoticeSchema,
  updateNoticeSchema,
  toggleNoticeSchema,
  deleteNoticeSchema,
  hasNoticeBranchScope,
  resolveNoticeExpiryIso,
  type CreateNoticeInput,
  type UpdateNoticeInput,
  type ToggleNoticeInput,
  type DeleteNoticeInput,
} from "@/lib/validations/notices";

export type {
  CreateNoticeInput,
  UpdateNoticeInput,
  ToggleNoticeInput,
  DeleteNoticeInput,
};

function revalidateNoticeWorkflowPaths(gymId: string) {
  revalidatePath(`/app/${gymId}/notices`);
  revalidatePath(`/portal/${gymId}/notices`);
  revalidatePath(`/app/${gymId}/dashboard`);
}

async function verifyActiveGymBranch(
  supabase: Awaited<ReturnType<typeof createClient>>,
  gymId: string,
  branchId: string
): Promise<boolean> {
  const { data: branch, error } = await supabase
    .from("branches")
    .select("id, gym_id, is_active")
    .eq("id", branchId)
    .eq("gym_id", gymId)
    .maybeSingle();

  if (error || !branch) return false;
  return branch.is_active !== false;
}

export async function createNoticeAction(input: CreateNoticeInput) {
  try {
    const validated = createNoticeSchema.parse(input);
    const targetBranchId = validated.branchId || null;

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "notices:manage",
      targetBranchId: targetBranchId || undefined,
    });

    if (!hasNoticeBranchScope(context, targetBranchId)) {
      return {
        success: false,
        error: "Permission denied: Select an authorized branch to publish this notice.",
      };
    }

    const expiry = resolveNoticeExpiryIso(validated.expiresAt);
    if (!expiry.ok) {
      return { success: false, error: expiry.error };
    }

    const supabase = await createClient();

    if (targetBranchId) {
      const validBranch = await verifyActiveGymBranch(
        supabase,
        context.gymId,
        targetBranchId
      );
      if (!validBranch) {
        return {
          success: false,
          error: "Selected branch was not found or is archived.",
        };
      }
    }

    const nowIso = new Date().toISOString();
    const { data: notice, error } = await supabase
      .from("notices")
      .insert({
        gym_id: context.gymId,
        branch_id: targetBranchId,
        title: validated.title.trim(),
        content: validated.content.trim(),
        priority: validated.priority,
        is_active: true,
        published_at: nowIso,
        expires_at: expiry.iso,
        created_by: context.userId,
        updated_at: nowIso,
      })
      .select("id")
      .single();

    if (error || !notice) {
      return {
        success: false,
        error: `Failed to post notice: ${error?.message || "Unknown error"}`,
      };
    }

    revalidateNoticeWorkflowPaths(context.gymId);
    return { success: true, noticeId: notice.id };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to post notice";
    return { success: false, error: message };
  }
}

export async function updateNoticeAction(input: UpdateNoticeInput) {
  try {
    const validated = updateNoticeSchema.parse(input);
    const nextBranchId = validated.branchId || null;

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "notices:manage",
      targetBranchId: nextBranchId || undefined,
    });

    if (!hasNoticeBranchScope(context, nextBranchId)) {
      return {
        success: false,
        error: "Permission denied: You cannot target that branch scope.",
      };
    }

    const expiry = resolveNoticeExpiryIso(validated.expiresAt);
    if (!expiry.ok) {
      return { success: false, error: expiry.error };
    }

    const supabase = await createClient();

    const { data: existing, error: fetchErr } = await supabase
      .from("notices")
      .select("id, gym_id, branch_id")
      .eq("id", validated.noticeId)
      .eq("gym_id", context.gymId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return { success: false, error: "Notice not found" };
    }

    if (!hasNoticeBranchScope(context, existing.branch_id)) {
      return {
        success: false,
        error: "Permission denied: No branch access to modify this notice.",
      };
    }

    if (nextBranchId) {
      const validBranch = await verifyActiveGymBranch(
        supabase,
        context.gymId,
        nextBranchId
      );
      if (!validBranch) {
        return {
          success: false,
          error: "Selected branch was not found or is archived.",
        };
      }
    }

    const { data: updated, error: updateErr } = await supabase
      .from("notices")
      .update({
        branch_id: nextBranchId,
        title: validated.title.trim(),
        content: validated.content.trim(),
        priority: validated.priority,
        expires_at: expiry.iso,
        updated_at: new Date().toISOString(),
      })
      .eq("id", validated.noticeId)
      .eq("gym_id", context.gymId)
      .select("id")
      .single();

    if (updateErr || !updated) {
      return {
        success: false,
        error: updateErr?.message || "Failed to update notice",
      };
    }

    revalidateNoticeWorkflowPaths(context.gymId);
    return { success: true, noticeId: updated.id };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update notice";
    return { success: false, error: message };
  }
}

export async function toggleNoticeAction(input: ToggleNoticeInput) {
  try {
    const validated = toggleNoticeSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "notices:manage",
    });

    const supabase = await createClient();

    const { data: existing, error: fetchErr } = await supabase
      .from("notices")
      .select("id, gym_id, branch_id")
      .eq("id", validated.noticeId)
      .eq("gym_id", context.gymId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return { success: false, error: "Notice not found" };
    }

    if (!hasNoticeBranchScope(context, existing.branch_id)) {
      return {
        success: false,
        error: "Permission denied: No branch access to modify this notice.",
      };
    }

    const { data: updated, error } = await supabase
      .from("notices")
      .update({
        is_active: validated.isActive,
        updated_at: new Date().toISOString(),
      })
      .eq("id", validated.noticeId)
      .eq("gym_id", context.gymId)
      .select("id")
      .single();

    if (error || !updated) {
      return {
        success: false,
        error: error?.message || "Failed to update notice status",
      };
    }

    revalidateNoticeWorkflowPaths(context.gymId);
    return { success: true };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to update notice status";
    return { success: false, error: message };
  }
}

export async function deleteNoticeAction(input: DeleteNoticeInput) {
  try {
    const validated = deleteNoticeSchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "notices:manage",
    });

    const supabase = await createClient();

    const { data: existing, error: fetchErr } = await supabase
      .from("notices")
      .select("id, gym_id, branch_id")
      .eq("id", validated.noticeId)
      .eq("gym_id", context.gymId)
      .maybeSingle();

    if (fetchErr || !existing) {
      return { success: false, error: "Notice not found" };
    }

    if (!hasNoticeBranchScope(context, existing.branch_id)) {
      return {
        success: false,
        error: "Permission denied: No branch access to delete this notice.",
      };
    }

    const { error } = await supabase
      .from("notices")
      .delete()
      .eq("id", validated.noticeId)
      .eq("gym_id", context.gymId);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidateNoticeWorkflowPaths(context.gymId);
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to delete notice";
    return { success: false, error: message };
  }
}
