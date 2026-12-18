import { cache } from "react";
import { createClient, getCachedUser, CachedUser } from "@/lib/supabase/server";
import { StaffRole } from "./roles";
import { Capability, hasCapability } from "./capabilities";
import { resolveTermStatus, type AccountTerms } from "./trial";

export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthorizationError";
  }
}

export interface GymRecord {
  id: string;
  name: string;
  phone?: string | null;
  account_id?: string;
  accounts?: {
    id?: string;
    owner_id?: string;
    status?: string;
    subscription_tier?: string;
    trial_ends_at?: string;
    grace_period_ends_at?: string;
  } | null;
}

export interface BranchRecord {
  id: string;
  name: string;
  code?: string | null;
  address?: string | null;
  city?: string | null;
  is_active: boolean;
}

export interface ProfileRecord {
  id: string;
  full_name?: string | null;
  phone?: string | null;
  avatar_url?: string | null;
}

export interface GymUserRecord {
  id: string;
  role: string;
  status: string;
  user_branch_access?: Array<{ branch_id: string }>;
}

export interface AuthorizedContext {
  userId: string;
  gymId: string;
  role: StaffRole;
  gymUserId: string;
  branchIds: string[];
  user: CachedUser;
  gym: GymRecord;
  gymUser?: GymUserRecord | null;
  branches: BranchRecord[];
  accessibleBranches: BranchRecord[];
  profile?: ProfileRecord | null;
  terms?: AccountTerms | null;
  trialStatus: {
    isPilot: boolean;
    isActive: boolean;
    daysRemaining: number;
    badgeText: string;
  };
}

/**
 * Request-level cached resolution of user, gym role, and authorized branches.
 * Collapses gym, gym_user, branches, and profile lookups into ONE Promise.all batch.
 * Using React's cache() ensures Supabase is queried only once per page load.
 */
export const getCachedGymAuthContext = cache(
  async (gymId: string): Promise<AuthorizedContext> => {
    const user = await getCachedUser();

    if (!user) {
      throw new AuthorizationError("Authentication required");
    }

    const supabase = await createClient();

    // Parallel fetch: gyms (with embedded account), gym_users, branches, and profile
    const [gymRes, gymUserRes, branchesRes, profileRes] = await Promise.all([
      // 1. The gyms record + linked account in a single query (eliminates extra accounts round-trips)
      supabase
        .from("gyms")
        .select(
          "id, name, phone, account_id, accounts(id, owner_id, subscription_tier, trial_ends_at)"
        )
        .eq("id", gymId)
        .maybeSingle(),

      // 2. The user's gym_users row (with nested user_branch_access(branch_id))
      supabase
        .from("gym_users")
        .select("id, role, status, user_branch_access(branch_id)")
        .eq("gym_id", gymId)
        .eq("user_id", user.id)
        .maybeSingle(),

      // 3. All active branches for gymId
      supabase
        .from("branches")
        .select("id, name, address, city, is_active")
        .eq("gym_id", gymId)
        .eq("is_active", true)
        .order("created_at", { ascending: true }),

      // 4. The user's profiles row
      supabase
        .from("profiles")
        .select("id, full_name, phone, avatar_url")
        .eq("id", user.id)
        .maybeSingle(),
    ]);

    const rawGym = gymRes.data as unknown as {
      id: string;
      name: string;
      phone?: string | null;
      account_id?: string;
      accounts?:
        | GymRecord["accounts"]
        | Array<NonNullable<GymRecord["accounts"]>>;
    } | null;

    let gymData: {
      id: string;
      name: string;
      phone?: string | null;
      account_id?: string;
    } | null = rawGym
      ? {
          id: rawGym.id,
          name: rawGym.name,
          phone: rawGym.phone,
          account_id: rawGym.account_id,
        }
      : null;

    let account: GymRecord["accounts"] = Array.isArray(rawGym?.accounts)
      ? rawGym.accounts[0] || null
      : rawGym?.accounts || null;

    interface FallbackOwnedAccount {
      id: string;
      owner_id: string;
      subscription_tier: string;
      trial_ends_at: string;
      gyms?:
        | { id: string; name: string; phone?: string | null; account_id?: string }
        | Array<{ id: string; name: string; phone?: string | null; account_id?: string }>;
    }

    // Rare fallback: if direct gym/embedded account lookup returned null (e.g. RLS edge case), query accounts directly
    if (!gymData || (!account && gymData.account_id)) {
      const { data: fallbackOwned } = await supabase
        .from("accounts")
        .select(
          "id, owner_id, subscription_tier, trial_ends_at, gyms(id, name, phone, account_id)"
        )
        .eq("owner_id", user.id)
        .maybeSingle();

      const resolvedOwned = (fallbackOwned as unknown as FallbackOwnedAccount | null) || null;

      if (!gymData && resolvedOwned) {
        const accountGyms = Array.isArray(resolvedOwned.gyms)
          ? resolvedOwned.gyms
          : resolvedOwned.gyms
            ? [resolvedOwned.gyms]
            : [];
        const matched = accountGyms.find((g) => g.id === gymId);
        if (matched) {
          gymData = {
            id: matched.id,
            name: matched.name,
            phone: matched.phone,
            account_id: resolvedOwned.id,
          };
        }
      }

      // Only bind ownedAccount when its ID matches the selected gym's account_id
      if (
        !account &&
        gymData &&
        resolvedOwned &&
        gymData.account_id &&
        resolvedOwned.id === gymData.account_id
      ) {
        account = {
          id: resolvedOwned.id,
          owner_id: resolvedOwned.owner_id,
          subscription_tier: resolvedOwned.subscription_tier,
          trial_ends_at: resolvedOwned.trial_ends_at,
        };
      }
    }

    if (!gymData) {
      throw new AuthorizationError("Gym workspace not found");
    }

    if (!account && gymData.account_id) {
      const { data: directAccount } = await supabase
        .from("accounts")
        .select("id, owner_id, subscription_tier, trial_ends_at")
        .eq("id", gymData.account_id)
        .maybeSingle();
      if (directAccount) {
        account = directAccount;
      }
    }

    // True ownership derives strictly from the selected gym's associated accounts.owner_id
    const isAccountOwner = Boolean(
      account &&
        account.id === gymData.account_id &&
        account.owner_id === user.id
    );

    const gymUser = (gymUserRes.data as unknown as GymUserRecord) || null;
    let role: StaffRole = "staff";
    let gymUserId = "";

    if (isAccountOwner) {
      role = "owner";
      gymUserId = gymUser?.id || user.id;
    } else if (gymUser) {
      if (gymUser.status !== "active") {
        throw new AuthorizationError("Account is suspended");
      }
      if (gymUser.role === "owner") {
        throw new AuthorizationError("Unable to verify account owner");
      }
      role = gymUser.role as StaffRole;
      gymUserId = gymUser.id;
    } else {
      throw new AuthorizationError("No staff access to this gym workspace");
    }

    // Active branches in this gym (no implicit branch creation during auth resolution)
    const branches = (branchesRes.data || []) as BranchRecord[];

    let accessibleBranches: BranchRecord[] = [];
    let branchIds: string[] = [];

    if (role === "owner" || role === "partner") {
      branchIds = branches.map((b) => b.id);
      accessibleBranches = branches;
    } else {
      // Fail closed: manager, staff, and trainer receive ONLY active branches explicitly assigned in user_branch_access
      const allowedSet = new Set(
        (gymUser?.user_branch_access || []).map((uba) => uba.branch_id)
      );
      accessibleBranches = branches.filter((b) => allowedSet.has(b.id));
      branchIds = accessibleBranches.map((b) => b.id);
    }

    // Keep billing details private. The database enforces capacity for every role.
    const result = isAccountOwner
      ? await supabase.rpc("workspace_entitlements_v1", { p_gym_id: gymId })
      : null;
    const terms = result && !result.error ? result.data as AccountTerms | null : null;
    const trialStatus = resolveTermStatus(terms);

    const profile = (profileRes.data as unknown as ProfileRecord) || null;

    const gym: GymRecord = {
      id: gymData.id,
      name: gymData.name,
      phone: gymData.phone,
      account_id: gymData.account_id,
      accounts: account,
    };

    return {
      userId: user.id,
      gymId,
      role,
      gymUserId,
      branchIds,
      user,
      gym,
      gymUser,
      branches,
      accessibleBranches,
      profile,
      terms,
      trialStatus,
    };
  }
);

export const getAuthorizedActionContext = cache(
  async (params: {
    gymId: string;
    capability?: Capability;
    targetBranchId?: string;
  }): Promise<AuthorizedContext> => {
    const context = await getCachedGymAuthContext(params.gymId);

    // Verify capability
    if (params.capability && !hasCapability(context.role, params.capability)) {
      throw new AuthorizationError(
        `Permission denied: Missing required capability '${params.capability}'`
      );
    }

    // Verify target branch access if requested
    if (params.targetBranchId && !context.branchIds.includes(params.targetBranchId)) {
      throw new AuthorizationError("Permission denied: No access to this branch");
    }

    return context;
  }
);

/**
 * Request-level cached gym access check.
 * Direct wrapper around getAuthorizedActionContext to share identical promises within the same render pass.
 */
export const requireGymAccess = cache(
  async (gymId: string, capability?: Capability, targetBranchId?: string) => {
    return getAuthorizedActionContext({ gymId, capability, targetBranchId });
  }
);

/**
 * Request-level cached current user lookup.
 */
export const getCurrentUser = cache(async () => {
  return getCachedUser();
});

