"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import {
  generateInvitationToken,
  hashToken,
  buildInvitationLinks,
  getAppBaseUrl,
} from "@/lib/auth/invitations";
import {
  StaffRole,
  canAssignRole,
  canModifyStaffTarget,
} from "@/lib/auth/roles";
import { z } from "zod";

const staffInviteSchema = z.object({
  gymId: z.string().uuid(),
  email: z.string().email().optional().or(z.literal("")),
  phone: z.string().optional().or(z.literal("")),
  role: z.enum(["partner", "manager", "staff", "trainer"]),
  branchIds: z.array(z.string().uuid()).default([]),
});

export async function createStaffInvitationAction(data: z.infer<typeof staffInviteSchema>) {
  const validation = staffInviteSchema.safeParse(data);
  if (!validation.success) {
    return { success: false, error: validation.error.issues[0]?.message || "Invalid input" };
  }

  const { gymId, email, phone, role, branchIds } = validation.data;

  // Authorization check: invitations:manage
  const authContext = await getAuthorizedActionContext({
    gymId,
    capability: "invitations:manage",
  });

  // Anti-Privilege Escalation: verify inviter has authority to grant this role
  if (!canAssignRole(authContext.role, role)) {
    return {
      success: false,
      error: `Permission denied: Cannot invite staff with role '${role}' (requires higher privileges)`,
    };
  }

  const supabase = await createClient();
  const uniqueBranchIds = Array.from(new Set(branchIds || []));

  // Validate that all attached branchIds strictly belong to this gym workspace and are active
  if (uniqueBranchIds.length > 0) {
    const { data: validBranches } = await supabase
      .from("branches")
      .select("id")
      .eq("gym_id", gymId)
      .eq("is_active", true)
      .in("id", uniqueBranchIds);

    const validBranchSet = new Set((validBranches || []).map((b) => b.id));
    const hasForeignBranch = uniqueBranchIds.some((id) => !validBranchSet.has(id));
    if (hasForeignBranch) {
      return {
        success: false,
        error: "One or more selected branches are inactive or do not belong to this gym workspace",
      };
    }
  }

  // Get gym name
  const { data: gym } = await supabase
    .from("gyms")
    .select("name")
    .eq("id", gymId)
    .single();

  const { rawToken, tokenHash } = generateInvitationToken();

  const cleanPhone = phone?.replace(/\D/g, "") || "";
  const resolvedEmail =
    email && email.trim()
      ? email.trim()
      : cleanPhone
      ? `${cleanPhone}@wa.invite`
      : `staff-${Date.now()}@invite.local`;

  const { data: invitation, error } = await supabase
    .from("invitations")
    .insert({
      gym_id: gymId,
      type: "staff",
      role,
      email: resolvedEmail,
      phone: cleanPhone || null,
      token_hash: tokenHash,
      branch_ids: uniqueBranchIds,
      status: "pending",
      invited_by: authContext.userId,
    })
    .select("id")
    .single();

  if (error || !invitation) {
    return { success: false, error: error?.message || "Failed to create invitation" };
  }

  revalidatePath(`/app/${gymId}/staff`);

  const baseUrl = getAppBaseUrl();
  const links = buildInvitationLinks({
    baseUrl,
    type: "staff",
    rawToken,
    gymName: gym?.name || "the gym",
    role,
    recipientPhone: phone || undefined,
  });

  return {
    success: true,
    invitationId: invitation.id,
    links,
  };
}

// Convenient alias for createStaffInvitationAction
export async function inviteStaffAction(data: z.infer<typeof staffInviteSchema>) {
  return createStaffInvitationAction(data);
}

export async function createMemberInvitationAction(params: {
  gymId: string;
  memberId: string;
}) {
  await getAuthorizedActionContext({
    gymId: params.gymId,
    capability: "members:manage",
  });

  return {
    success: false,
    disabled: true,
    error:
      "Member portal invitations are temporarily disabled pending the Batch 07 Member Portal security release.",
  };
}

export async function revokeInvitationAction(params: {
  gymId: string;
  invitationId: string;
}) {
  try {
    await getAuthorizedActionContext({
      gymId: params.gymId,
      capability: "invitations:manage",
    });

    const supabase = await createClient();

    const { data: revoked, error } = await supabase
      .from("invitations")
      .update({ status: "revoked" })
      .eq("id", params.invitationId)
      .eq("gym_id", params.gymId)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();

    if (error) {
      return { success: false, error: error.message };
    }

    if (!revoked) {
      return {
        success: false,
        error: "Invitation not found or is no longer pending.",
      };
    }

    revalidatePath(`/app/${params.gymId}/staff`);
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to revoke invitation";
    return { success: false, error: message };
  }
}

export async function toggleStaffStatusAction(params: {
  gymId: string;
  gymUserId: string;
  status: "active" | "suspended";
}) {
  try {
    const context = await getAuthorizedActionContext({
      gymId: params.gymId,
      capability: "staff:manage",
    });

    const supabase = await createClient();

    const { data: targetUser, error: fetchErr } = await supabase
      .from("gym_users")
      .select("id, role, status, user_id")
      .eq("id", params.gymUserId)
      .eq("gym_id", params.gymId)
      .maybeSingle();

    if (fetchErr || !targetUser) {
      return { success: false, error: "Staff member not found" };
    }

    const isTargetAccountOwner = Boolean(
      context.gym.accounts?.owner_id &&
        context.gym.accounts.owner_id === targetUser.user_id
    );
    const actionKind = params.status === "suspended" ? "suspend" : "reactivate";

    let activeOwnerCount = 0;
    if (targetUser.role === "owner" && params.status === "suspended") {
      const { data: owners } = await supabase
        .from("gym_users")
        .select("id")
        .eq("gym_id", params.gymId)
        .eq("role", "owner")
        .eq("status", "active");
      activeOwnerCount = owners?.length || 0;
    }

    const guardCheck = canModifyStaffTarget({
      operatorRole: context.role,
      targetRole: targetUser.role as StaffRole,
      isTargetAccountOwner,
      activeOwnerCount,
      action: actionKind,
    });
    if (!guardCheck.allowed) {
      return { success: false, error: guardCheck.reason };
    }

    const { error } = await supabase
      .from("gym_users")
      .update({ status: params.status })
      .eq("id", params.gymUserId)
      .eq("gym_id", params.gymId);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath(`/app/${params.gymId}/staff`);
    revalidatePath(`/app/${params.gymId}/branches`);
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update staff status";
    return { success: false, error: message };
  }
}

export async function updateStaffRoleAction(params: {
  gymId: string;
  gymUserId: string;
  newRole: StaffRole;
  branchIds?: string[];
}) {
  try {
    const context = await getAuthorizedActionContext({
      gymId: params.gymId,
      capability: "staff:manage",
    });

    const supabase = await createClient();

    const { data: targetUser, error: fetchErr } = await supabase
      .from("gym_users")
      .select("id, role, status, user_id")
      .eq("id", params.gymUserId)
      .eq("gym_id", params.gymId)
      .maybeSingle();

    if (fetchErr || !targetUser) {
      return { success: false, error: "Staff member not found" };
    }

    // Only owners can promote or assign owner role; non-owners can only assign below their hierarchy
    if (!canAssignRole(context.role, params.newRole)) {
      if (params.newRole === "owner") {
        return { success: false, error: "Permission denied: Only an existing owner can promote another user to owner" };
      }
      return { success: false, error: `Permission denied: Cannot assign role '${params.newRole}' (requires higher privileges)` };
    }

    const isTargetAccountOwner = Boolean(
      context.gym.accounts?.owner_id &&
        context.gym.accounts.owner_id === targetUser.user_id
    );
    const isDemotion = targetUser.role === "owner" && params.newRole !== "owner";

    let activeOwnerCount = 0;
    if (isDemotion) {
      const { data: owners } = await supabase
        .from("gym_users")
        .select("id")
        .eq("gym_id", params.gymId)
        .eq("role", "owner")
        .eq("status", "active");
      activeOwnerCount = owners?.length || 0;
    }

    const roleGuard = canModifyStaffTarget({
      operatorRole: context.role,
      targetRole: targetUser.role as StaffRole,
      isTargetAccountOwner,
      activeOwnerCount,
      action: isDemotion ? "demote" : "role_change",
    });
    if (!roleGuard.allowed) {
      return { success: false, error: roleGuard.reason };
    }

    // Validate requested branch assignments before mutating role or branch rows
    let nextBranchIdsToPersist: string[] | null = null;
    if (params.branchIds !== undefined) {
      if (params.newRole === "owner" || params.newRole === "partner") {
        nextBranchIdsToPersist = [];
      } else {
        const { data: activeBranches, error: branchFetchErr } = await supabase
          .from("branches")
          .select("id")
          .eq("gym_id", params.gymId)
          .eq("is_active", true);

        if (branchFetchErr) {
          return { success: false, error: branchFetchErr.message };
        }

        const activeBranchIds = new Set((activeBranches || []).map((b) => b.id));
        const uniqueRequested = Array.from(new Set(params.branchIds));

        const invalidBranch = uniqueRequested.find((id) => !activeBranchIds.has(id));
        if (invalidBranch) {
          return {
            success: false,
            error: "One or more selected branches are inactive or do not belong to this gym.",
          };
        }

        if (activeBranchIds.size > 1 && uniqueRequested.length === 0) {
          return {
            success: false,
            error: "Select at least one active branch for this staff member.",
          };
        }

        nextBranchIdsToPersist =
          uniqueRequested.length > 0
            ? uniqueRequested
            : activeBranches?.[0]?.id
            ? [activeBranches[0].id]
            : [];
      }
    }

    if (params.newRole !== targetUser.role) {
      const { error } = await supabase
        .from("gym_users")
        .update({ role: params.newRole, updated_at: new Date().toISOString() })
        .eq("id", params.gymUserId)
        .eq("gym_id", params.gymId);

      if (error) {
        return { success: false, error: error.message };
      }
    }

    if (nextBranchIdsToPersist !== null) {
      const { error: deleteAccessErr } = await supabase
        .from("user_branch_access")
        .delete()
        .eq("gym_user_id", params.gymUserId);

      if (deleteAccessErr) {
        return { success: false, error: deleteAccessErr.message };
      }

      if (nextBranchIdsToPersist.length > 0) {
        const { error: insertAccessErr } = await supabase
          .from("user_branch_access")
          .insert(
            nextBranchIdsToPersist.map((branchId) => ({
              gym_user_id: params.gymUserId,
              branch_id: branchId,
            }))
          );

        if (insertAccessErr) {
          return { success: false, error: insertAccessErr.message };
        }
      }
    }

    revalidatePath(`/app/${params.gymId}/staff`);
    revalidatePath(`/app/${params.gymId}/branches`);
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to update staff role";
    return { success: false, error: message };
  }
}

export async function deleteStaffMemberAction(params: {
  gymId: string;
  gymUserId: string;
}) {
  try {
    const context = await getAuthorizedActionContext({
      gymId: params.gymId,
      capability: "staff:manage",
    });

    const supabase = await createClient();

    const { data: targetUser, error: fetchErr } = await supabase
      .from("gym_users")
      .select("id, role, status, user_id")
      .eq("id", params.gymUserId)
      .eq("gym_id", params.gymId)
      .maybeSingle();

    if (fetchErr || !targetUser) {
      return { success: false, error: "Staff member not found" };
    }

    const isTargetAccountOwner = Boolean(
      context.gym.accounts?.owner_id &&
        context.gym.accounts.owner_id === targetUser.user_id
    );

    let activeOwnerCount = 0;
    if (targetUser.role === "owner") {
      const { data: owners } = await supabase
        .from("gym_users")
        .select("id")
        .eq("gym_id", params.gymId)
        .eq("role", "owner")
        .eq("status", "active");
      activeOwnerCount = owners?.length || 0;
    }

    const removeGuard = canModifyStaffTarget({
      operatorRole: context.role,
      targetRole: targetUser.role as StaffRole,
      isTargetAccountOwner,
      activeOwnerCount,
      action: "remove",
    });
    if (!removeGuard.allowed) {
      return { success: false, error: removeGuard.reason };
    }

    const { error } = await supabase
      .from("gym_users")
      .delete()
      .eq("id", params.gymUserId)
      .eq("gym_id", params.gymId);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath(`/app/${params.gymId}/staff`);
    revalidatePath(`/app/${params.gymId}/branches`);
    return { success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to remove staff member";
    return { success: false, error: message };
  }
}

export async function verifyInvitationTokenAction(rawToken: string) {
  const tokenHash = hashToken(rawToken);
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("verify_invitation_token", {
    p_token_hash: tokenHash,
  });

  if (error || !data) {
    return { valid: false, error: error?.message || "Verification failed" };
  }

  return data;
}

export async function acceptStaffInvitationAction(rawToken: string) {
  const tokenHash = hashToken(rawToken);
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      success: false,
      error: "Please sign in or create an account to accept this invitation.",
    };
  }

  // The RPC provisions a missing profile only after validating the invitation.
  const { data, error } = await supabase.rpc("accept_staff_invitation_v2", {
    p_token_hash: tokenHash,
  });

  if (error) {
    return { success: false, error: error.message };
  }

  if (!data || typeof data !== "object" || (data as { success?: boolean }).success !== true) {
    return {
      success: false,
      error:
        (data as { error?: string } | null)?.error ||
        "Unable to accept staff invitation.",
    };
  }

  const acceptedGymId = (data as { gym_id?: string } | null)?.gym_id;
  if (acceptedGymId) {
    revalidatePath(`/app/${acceptedGymId}/staff`);
    revalidatePath(`/app/${acceptedGymId}/branches`);
  }

  return { success: true, data };
}

export async function acceptMemberClaimAction(_rawToken: string) {
  void _rawToken;
  return {
    success: false,
    disabled: true,
    error:
      "Member portal claim links are temporarily disabled pending Batch 07 security upgrades. Please contact your gym front desk.",
  };
}
