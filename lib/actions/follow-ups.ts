"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { getTodayIST } from "@/lib/utils";
import { isValidCalendarISODate } from "@/lib/member-form-utils";
import { roundMoney } from "@/lib/utils/membership-dues";
import {
  isMissingFollowUpTableError,
  validateScriptTemplate,
  type FollowUpScriptCategory,
} from "@/lib/follow-ups/scripts";

const CHANNEL_VALUES = ["call", "whatsapp", "desk", "promise"] as const;
const EVENT_TYPE_VALUES = ["initiated", "outcome_logged"] as const;
const SCRIPT_CATEGORIES = [
  "expiry",
  "renewal",
  "outstanding_dues",
  "promise_to_pay",
  "welcome",
  "general",
] as const;

const recordFollowUpActivitySchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  branchId: z.string().uuid("Invalid branch ID"),
  memberId: z.string().uuid("Invalid member ID"),
  membershipId: z.string().uuid("Invalid membership ID").optional().nullable(),
  eventType: z.enum(EVENT_TYPE_VALUES),
  channel: z.enum(CHANNEL_VALUES),
  outcome: z.string().trim().min(2, "Outcome is required").max(160, "Outcome is too long"),
  note: z.string().trim().max(500, "Note cannot exceed 500 characters").optional().nullable(),
  nextFollowUpDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid next follow-up date")
    .optional()
    .nullable()
    .or(z.literal("")),
  promiseDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid promise date")
    .optional()
    .nullable()
    .or(z.literal("")),
  promiseAmount: z.number().positive("Promise amount must be greater than zero").optional().nullable(),
  idempotencyKey: z.string().trim().min(1).max(160).optional().nullable(),
});

export type RecordFollowUpActivityInput = z.input<typeof recordFollowUpActivitySchema>;

export async function recordFollowUpActivityAction(input: RecordFollowUpActivityInput) {
  try {
    const validated = recordFollowUpActivitySchema.parse(input);

    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "members:manage",
      targetBranchId: validated.branchId,
    });

    if (context.role === "trainer") {
      return {
        success: false,
        error: "Permission denied: Trainers cannot access or record follow-up activity.",
      };
    }

    const todayIST = getTodayIST();
    const nextDate = validated.nextFollowUpDate?.trim() || null;
    if (nextDate) {
      if (!isValidCalendarISODate(nextDate)) {
        return { success: false, error: "Invalid next follow-up date." };
      }
      if (nextDate < todayIST) {
        return { success: false, error: "Next follow-up date cannot be in the past." };
      }
    }

    const promiseDate = validated.promiseDate?.trim() || null;
    if (promiseDate) {
      if (!isValidCalendarISODate(promiseDate)) {
        return { success: false, error: "Invalid promise date." };
      }
      if (promiseDate < todayIST) {
        return { success: false, error: "Promise-to-pay date cannot be in the past." };
      }
    }

    const promiseAmount =
      validated.promiseAmount !== undefined && validated.promiseAmount !== null
        ? roundMoney(validated.promiseAmount)
        : null;
    if (promiseAmount !== null && (!Number.isFinite(promiseAmount) || promiseAmount <= 0)) {
      return { success: false, error: "Promise amount must be greater than ₹0." };
    }
    if (promiseAmount !== null && !promiseDate) {
      return { success: false, error: "Promise amount requires a promise-to-pay date." };
    }
    if (validated.channel === "promise" && !promiseDate) {
      return { success: false, error: "Please select a promise-to-pay date." };
    }
    if (promiseDate && validated.channel !== "promise") {
      return { success: false, error: "Promise date is only allowed for promise-to-pay entries." };
    }

    if (validated.eventType === "initiated") {
      if (validated.channel !== "call" && validated.channel !== "whatsapp") {
        return { success: false, error: "Initiated communication must use Call or WhatsApp." };
      }
      if (nextDate || promiseDate || promiseAmount !== null) {
        return {
          success: false,
          error: "Initiated communication cannot record follow-up schedules or payment promises.",
        };
      }
    }

    // Never allow an initiated dialer/WhatsApp open to masquerade as a confirmed completed outcome
    const safeOutcome =
      validated.eventType === "initiated"
        ? validated.channel === "whatsapp"
          ? "WhatsApp opened (initiated)"
          : "Call dialer opened (initiated)"
        : validated.outcome.trim();

    const supabase = await createClient();

    // Verify target member belongs strictly to active branch & gym
    const { data: memberRow, error: memberErr } = await supabase
      .from("members")
      .select("id, branch_id, status, branches!inner(gym_id, is_active)")
      .eq("id", validated.memberId)
      .maybeSingle();

    if (memberErr || !memberRow) {
      return { success: false, error: "Member not found." };
    }
    const branchMeta = memberRow.branches as unknown as {
      gym_id?: string;
      is_active?: boolean;
    } | null;
    if (
      memberRow.branch_id !== validated.branchId ||
      (branchMeta?.gym_id && branchMeta.gym_id !== context.gymId)
    ) {
      return { success: false, error: "Member does not belong to the authorized branch or gym." };
    }
    if (branchMeta && branchMeta.is_active === false) {
      return { success: false, error: "Target branch is archived or inactive." };
    }
    if (memberRow.status === "archived") {
      return { success: false, error: "Cannot record follow-up activity for an archived member." };
    }

    // Verify supplied membership_id belongs strictly to this member & branch/gym context
    if (validated.membershipId) {
      const { data: msRow, error: msErr } = await supabase
        .from("memberships")
        .select("id, member_id, branch_id, gym_id")
        .eq("id", validated.membershipId)
        .maybeSingle();

      if (msErr || !msRow) {
        return { success: false, error: "Referenced membership record was not found." };
      }
      const msRowTyped = msRow as {
        id: string;
        member_id: string;
        branch_id?: string | null;
        gym_id?: string | null;
      };
      if (
        msRowTyped.member_id !== validated.memberId ||
        (msRowTyped.branch_id && msRowTyped.branch_id !== validated.branchId) ||
        (msRowTyped.gym_id && msRowTyped.gym_id !== context.gymId)
      ) {
        return {
          success: false,
          error: "Membership does not belong to the target member, branch, or gym.",
        };
      }
    }

    // Execute atomic DB persistence RPC (enforces auth.uid(), role, active branch, and idempotency hash)
    const { data: rpcResult, error: rpcErr } = await supabase.rpc(
      "record_follow_up_activity_v1",
      {
        p_gym_id: context.gymId,
        p_branch_id: validated.branchId,
        p_member_id: validated.memberId,
        p_event_type: validated.eventType,
        p_channel: validated.channel,
        p_outcome: safeOutcome,
        p_membership_id: validated.membershipId || null,
        p_note: validated.note?.trim() || null,
        p_next_follow_up_date: nextDate,
        p_promise_date: promiseDate,
        p_promise_amount: promiseAmount,
        p_idempotency_key: validated.idempotencyKey || null,
      }
    );

    if (rpcErr) {
      if (isMissingFollowUpTableError(rpcErr)) {
        return {
          success: false,
          persistencePendingMigration: true,
          error: "Follow-up database persistence requires the pending Supabase migration.",
        };
      }
      if (rpcErr.code === "23505" || String(rpcErr.message).toLowerCase().includes("idempotency")) {
        return {
          success: false,
          error: "Duplicate request key cannot be reused with modified follow-up data.",
        };
      }
      return { success: false, error: rpcErr.message };
    }

    const parsedRpc = (rpcResult || {}) as {
      activity_id?: string;
      created_at?: string;
      is_duplicate?: boolean;
      state_status?: string;
    };

    if (!parsedRpc.activity_id) {
      return { success: false, error: "Follow-up activity was not confirmed." };
    }
    if (parsedRpc.is_duplicate) {
      return {
        success: true,
        isDuplicate: true,
        activityId: parsedRpc.activity_id,
        createdAt: parsedRpc.created_at,
        stateStatus: parsedRpc.state_status,
      };
    }

    revalidatePath(`/app/${context.gymId}/follow-ups`);
    revalidatePath(`/app/${context.gymId}/members/${validated.memberId}`);

    return {
      success: true,
      activityId: parsedRpc.activity_id,
      createdAt: parsedRpc.created_at,
      stateStatus: parsedRpc.state_status,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save follow-up activity";
    return { success: false, error: message };
  }
}

const saveScriptSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  scriptId: z.string().uuid("Invalid script ID").optional().nullable(),
  scriptKey: z.string().trim().max(80).optional().nullable(),
  category: z.enum(SCRIPT_CATEGORIES),
  title: z.string().trim().min(2, "Script title must be at least 2 characters").max(70, "Title too long"),
  template: z.string().trim().min(5, "Message template is too short").max(1000, "Message template too long"),
});

export async function saveFollowUpScriptAction(input: z.infer<typeof saveScriptSchema>) {
  try {
    const validated = saveScriptSchema.parse(input);
    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "members:manage",
    });

    if (context.role === "staff" || context.role === "trainer") {
      return {
        success: false,
        error: "Permission denied: Only owners, partners, or managers can customize shared scripts.",
      };
    }

    const tplCheck = validateScriptTemplate(validated.template);
    if (!tplCheck.valid) {
      return { success: false, error: tplCheck.error || "Invalid script template." };
    }

    const supabase = await createClient();
    const nowIso = new Date().toISOString();

    if (validated.scriptId) {
      const { data: updated, error } = await supabase
        .from("follow_up_scripts")
        .update({
          category: validated.category,
          title: validated.title.trim(),
          template: validated.template.trim(),
          is_active: true,
          updated_by: context.userId,
          updated_at: nowIso,
        })
        .eq("id", validated.scriptId)
        .eq("gym_id", context.gymId)
        .select("id, key:script_key, category, title, template, is_active")
        .maybeSingle();

      if (error) {
        if (isMissingFollowUpTableError(error)) {
          return {
            success: false,
            persistencePendingMigration: true,
            error: "Shared message scripts require the pending Supabase migration.",
          };
        }
        return { success: false, error: error.message };
      }
      if (!updated) {
        return { success: false, error: "Script not found in this gym workspace." };
      }
      revalidatePath(`/app/${context.gymId}/follow-ups`);
      return { success: true, script: updated };
    }

    const payload = {
      gym_id: context.gymId,
      script_key: validated.scriptKey?.trim() || null,
      category: validated.category,
      title: validated.title.trim(),
      template: validated.template.trim(),
      is_active: true,
      created_by: context.userId,
      updated_by: context.userId,
      updated_at: nowIso,
    };

    const { data: inserted, error } = await supabase
      .from("follow_up_scripts")
      .insert(payload)
      .select("id, key:script_key, category, title, template, is_active")
      .single();

    if (error) {
      if (isMissingFollowUpTableError(error)) {
        return {
          success: false,
          persistencePendingMigration: true,
          error: "Shared message scripts require the pending Supabase migration.",
        };
      }
      return { success: false, error: error.message };
    }

    revalidatePath(`/app/${context.gymId}/follow-ups`);
    return { success: true, script: inserted };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to save message script";
    return { success: false, error: message };
  }
}

export async function archiveFollowUpScriptAction(params: {
  gymId: string;
  scriptId: string;
}) {
  try {
    const gymId = z.string().uuid().parse(params.gymId);
    const scriptId = z.string().uuid().parse(params.scriptId);

    const context = await getAuthorizedActionContext({
      gymId,
      capability: "members:manage",
    });

    if (context.role === "staff" || context.role === "trainer") {
      return {
        success: false,
        error: "Permission denied: Only owners, partners, or managers can archive shared scripts.",
      };
    }

    const supabase = await createClient();
    const { data: archived, error } = await supabase
      .from("follow_up_scripts")
      .update({
        is_active: false,
        updated_by: context.userId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", scriptId)
      .eq("gym_id", context.gymId)
      .select("id")
      .maybeSingle();

    if (error) {
      if (isMissingFollowUpTableError(error)) {
        return {
          success: false,
          persistencePendingMigration: true,
          error: "Shared message scripts require the pending Supabase migration.",
        };
      }
      return { success: false, error: error.message };
    }

    if (!archived) {
      return { success: false, error: "Script not found in this gym workspace." };
    }

    revalidatePath(`/app/${context.gymId}/follow-ups`);
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to archive message script";
    return { success: false, error: message };
  }
}

const localImportSchema = z.object({
  gymId: z.string().uuid("Invalid gym ID"),
  logs: z
    .array(
      z.object({
        clientId: z.string().trim().min(1).max(160),
        memberId: z.string().uuid(),
        channel: z.enum(["Call", "WhatsApp", "Promise", "Desk"]),
        outcome: z.string().trim().min(1).max(160),
        note: z.string().trim().max(500).optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
    )
    .max(200)
    .default([]),
  statusNotes: z
    .array(
      z.object({
        memberId: z.string().uuid(),
        statusText: z.string().trim().min(1).max(200),
      })
    )
    .max(200)
    .default([]),
  scripts: z
    .array(
      z.object({
        key: z.string().trim().min(1).max(80),
        category: z.enum(SCRIPT_CATEGORIES).default("general"),
        title: z.string().trim().min(2).max(70),
        template: z.string().trim().min(5).max(1000),
      })
    )
    .max(50)
    .default([]),
});

export async function importLocalFollowUpsAction(input: z.infer<typeof localImportSchema>) {
  try {
    const validated = localImportSchema.parse(input);
    const context = await getAuthorizedActionContext({
      gymId: validated.gymId,
      capability: "members:manage",
    });

    if (context.role === "trainer") {
      return {
        success: false,
        error: "Permission denied: Trainers cannot import follow-up records.",
      };
    }

    const supabase = await createClient();

    // Only import logs & status notes belonging strictly to non-archived members inside active authorized branches of this gym
    const candidateMemberIds = Array.from(
      new Set([
        ...validated.logs.map((l) => l.memberId),
        ...validated.statusNotes.map((s) => s.memberId),
      ])
    );
    const memberBranchMap = new Map<string, string>();

    if (candidateMemberIds.length > 0) {
      let q = supabase
        .from("members")
        .select("id, branch_id, status, branches!inner(gym_id, is_active)")
        .eq("branches.gym_id", context.gymId)
        .eq("branches.is_active", true)
        .neq("status", "archived")
        .in("id", candidateMemberIds);
      if (context.branchIds.length > 0) {
        q = q.in("branch_id", context.branchIds);
      }
      const { data: validMembers, error: memberLookupErr } = await q;
      if (memberLookupErr) {
        return { success: false, error: memberLookupErr.message };
      }
      (validMembers || []).forEach((m) => {
        memberBranchMap.set(m.id, m.branch_id);
      });
    }

    const importedLogIds: string[] = [];
    const importedMemberIdSet = new Set<string>();
    const unimportedMemberIdSet = new Set<string>();
    const skippedLogIds: string[] = [];
    const rejectedLogIds: string[] = [];

    for (const log of validated.logs) {
      const branchId = memberBranchMap.get(log.memberId);
      if (!branchId || !isValidCalendarISODate(log.date)) {
        skippedLogIds.push(log.clientId);
        unimportedMemberIdSet.add(log.memberId);
        continue;
      }

      // Legacy untyped Promise notes from browser storage lack structured future promise_date,
      // so preserve them safely with original date context without violating promise DB invariants.
      const normalizedChannel: "call" | "whatsapp" | "desk" =
        log.channel === "WhatsApp"
          ? "whatsapp"
          : log.channel === "Call"
          ? "call"
          : "desk";

      const migratedNotePrefix =
        log.channel === "Promise"
          ? `[Migrated promise note (${log.date})]`
          : `[Migrated browser log (${log.date})]`;
      const cleanNote = log.note ? `${migratedNotePrefix} ${log.note}` : migratedNotePrefix;

      const { error: rpcErr } = await supabase.rpc("record_follow_up_activity_v1", {
        p_gym_id: context.gymId,
        p_branch_id: branchId,
        p_member_id: log.memberId,
        p_event_type: "outcome_logged",
        p_channel: normalizedChannel,
        p_outcome: log.outcome.slice(0, 160),
        p_membership_id: null,
        p_note: cleanNote.slice(0, 500),
        p_next_follow_up_date: null,
        p_promise_date: null,
        p_promise_amount: null,
        p_idempotency_key: `local-mig:${log.memberId}:${log.clientId.slice(0, 96)}`,
      });

      if (rpcErr) {
        if (isMissingFollowUpTableError(rpcErr)) {
          return {
            success: false,
            persistencePendingMigration: true,
            error: "Follow-up database persistence requires the pending Supabase migration.",
          };
        }
        rejectedLogIds.push(log.clientId);
        unimportedMemberIdSet.add(log.memberId);
        continue;
      }

      importedLogIds.push(log.clientId);
      importedMemberIdSet.add(log.memberId);
    }

    const importedStatusMemberIds: string[] = [];
    for (const st of validated.statusNotes) {
      if (importedMemberIdSet.has(st.memberId) || unimportedMemberIdSet.has(st.memberId)) {
        continue;
      }
      const branchId = memberBranchMap.get(st.memberId);
      if (!branchId) continue;

      const lower = st.statusText.toLowerCase();
      const channel: "call" | "whatsapp" | "desk" = lower.startsWith("whatsapp")
        ? "whatsapp"
        : lower.startsWith("call")
        ? "call"
        : "desk";
      const outcomeText = st.statusText.includes("·")
        ? st.statusText.split("·").slice(1).join("·").trim() || st.statusText
        : st.statusText;

      const { error: statusRpcErr } = await supabase.rpc("record_follow_up_activity_v1", {
        p_gym_id: context.gymId,
        p_branch_id: branchId,
        p_member_id: st.memberId,
        p_event_type: "outcome_logged",
        p_channel: channel,
        p_outcome: outcomeText.slice(0, 160),
        p_membership_id: null,
        p_note: `[Migrated browser status] ${st.statusText}`.slice(0, 500),
        p_next_follow_up_date: null,
        p_promise_date: null,
        p_promise_amount: null,
        p_idempotency_key: `local-mig-status:${st.memberId}`,
      });

      if (statusRpcErr) {
        if (isMissingFollowUpTableError(statusRpcErr)) {
          return {
            success: false,
            persistencePendingMigration: true,
            error: "Follow-up database persistence requires the pending Supabase migration.",
          };
        }
        unimportedMemberIdSet.add(st.memberId);
        continue;
      }

      importedStatusMemberIds.push(st.memberId);
      importedMemberIdSet.add(st.memberId);
    }

    const importedScriptKeys: string[] = [];
    const rejectedScriptKeys: string[] = [];

    if (
      validated.scripts.length > 0 &&
      context.role !== "staff"
    ) {
      for (const script of validated.scripts) {
        const tplRes = validateScriptTemplate(script.template);
        if (!tplRes.valid) {
          rejectedScriptKeys.push(script.key);
          continue;
        }

        const { error: scriptErr } = await supabase.from("follow_up_scripts").insert({
          gym_id: context.gymId,
          script_key: script.key,
          category: script.category as FollowUpScriptCategory,
          title: script.title,
          template: script.template,
          is_active: true,
          created_by: context.userId,
          updated_by: context.userId,
        });

        if (scriptErr && isMissingFollowUpTableError(scriptErr)) {
          return {
            success: false,
            persistencePendingMigration: true,
            error: "Shared message scripts require the pending Supabase migration.",
          };
        }
        if (scriptErr) {
          rejectedScriptKeys.push(script.key);
        } else {
          importedScriptKeys.push(script.key);
        }
      }
    } else if (validated.scripts.length > 0) {
      validated.scripts.forEach((s) => rejectedScriptKeys.push(s.key));
    }

    const fullyImportedMemberIds = Array.from(importedMemberIdSet).filter(
      (id) => !unimportedMemberIdSet.has(id)
    );

    revalidatePath(`/app/${context.gymId}/follow-ups`);
    return {
      success: true,
      importedLogs: importedLogIds.length,
      importedStatusNotes: importedStatusMemberIds.length,
      skippedLogs: skippedLogIds.length,
      rejectedLogs: rejectedLogIds.length,
      importedScripts: importedScriptKeys.length,
      importedLogIds,
      importedStatusMemberIds,
      importedMemberIds: fullyImportedMemberIds,
      importedScriptKeys,
      skippedLogIds,
      rejectedLogIds,
      rejectedScriptKeys,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to import local follow-ups";
    return { success: false, error: message };
  }
}
