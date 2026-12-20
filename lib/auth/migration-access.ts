import { AuthorizationError, type AuthorizedContext, type BranchRecord } from "./guard";

/**
 * Checks whether the current user satisfies Quick Migration requirements:
 * Matches `public.quick_import_members_v1` SQL authorization contract:
 * - Active `gym_users` row is required
 * - Role must strictly be 'owner' or 'manager' ('partner', 'staff', 'trainer' denied)
 */
export function canRunQuickMigration(
  context: Pick<AuthorizedContext, "gymUser" | "role">
): boolean {
  if (context.role === "owner") {
    return true;
  }
  const gu = context.gymUser;
  if (!gu || gu.status !== "active") {
    return false;
  }
  return gu.role === "owner" || gu.role === "manager";
}

/**
 * Resolves destination branches strictly authorized for Quick Migration:
 * - Owners receive all active branches in their gym
 * - Managers receive ONLY branches explicitly present in `user_branch_access`
 *   (fail-closed if empty, never inheriting guard.ts fallback)
 */
export function getQuickMigrationAuthorizedBranches(
  context: Pick<AuthorizedContext, "gymUser" | "role" | "branches">
): BranchRecord[] {
  if (!canRunQuickMigration(context)) {
    return [];
  }

  const activeBranches = context.branches.filter((b) => b.is_active !== false);

  if (context.role === "owner" || context.gymUser?.role === "owner") {
    return activeBranches;
  }

  if (context.gymUser?.role === "manager") {
    const mappedIds = new Set(
      (context.gymUser.user_branch_access || []).map((uba) => uba.branch_id)
    );
    if (mappedIds.size === 0) {
      return [];
    }
    return activeBranches.filter((b) => mappedIds.has(b.id));
  }

  return [];
}

/**
 * Throws `AuthorizationError` unless the user is an active owner or
 * branch-mapped manager permitted to import into `targetBranchId`.
 */
export function assertQuickMigrationBranchAccess(
  context: Pick<AuthorizedContext, "gymUser" | "role" | "branches">,
  targetBranchId: string
): void {
  if (!canRunQuickMigration(context)) {
    throw new AuthorizationError(
      "Permission denied: Quick member migration is restricted to gym owners and branch-authorized managers."
    );
  }

  const allowedBranches = getQuickMigrationAuthorizedBranches(context);
  if (!allowedBranches.some((b) => b.id === targetBranchId)) {
    throw new AuthorizationError(
      "Permission denied: You do not have branch authorization to migrate members into this branch."
    );
  }
}
