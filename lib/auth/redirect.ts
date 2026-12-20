import { createClient, getCachedUser, CachedUser } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface PersonaDestination {
  path: string;
  type: "staff" | "member" | "selector" | "onboarding";
}

/**
 * Validates that a redirect target is a safe internal relative path.
 * Rejects absolute URLs (http://, https://), protocol-relative URLs (//),
 * backslash paths (\), non-HTTP protocols (javascript:), and control characters.
 */
export function isSafeInternalRedirect(path: string | null | undefined): path is string {
  if (!path || typeof path !== "string") return false;
  const trimmed = path.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/@") ||
    trimmed.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return false;
  }
  try {
    const url = new URL(trimmed, "https://gymapra.internal");
    return (
      url.origin === "https://gymapra.internal" &&
      url.pathname.startsWith("/") &&
      !url.pathname.startsWith("//")
    );
  } catch {
    return false;
  }
}

/**
 * Authoritative server-side redirect resolver:
 * - 0 gyms and no member profile -> /onboarding
 * - Owner/staff of exactly 1 gym (and 0 member portals) -> /app/[gymId]/dashboard (bypasses /select-workspace)
 * - Only a member of exactly 1 gym (and 0 staff gyms) -> /portal/[gymId]/dashboard (bypasses /select-workspace)
 * - Multiple authorized destinations (>1 staff, >1 member, or both) -> /select-workspace
 * Never trusts client cookies without server-side database verification.
 */
export async function resolvePostLoginRedirect(
  client?: SupabaseClient,
  currentUser?: CachedUser | null
): Promise<PersonaDestination> {
  const supabase = client || (await createClient());
  const user = currentUser !== undefined ? currentUser : await getCachedUser();

  if (!user) {
    return { path: "/login", type: "onboarding" };
  }

  // Parallel fetch: owned gyms, staff gyms, active member profiles, and receipt-only inactive workspaces
  const [ownedAccountsRes, rawStaffRes, memberProfilesRes, receiptWorkspacesRes] = await Promise.all([
    supabase
      .from("accounts")
      .select("id, gyms ( id, name )")
      .eq("owner_id", user.id),
    supabase
      .from("gym_users")
      .select("gym_id, role, gyms ( id, name )")
      .eq("user_id", user.id)
      .eq("status", "active"),
    supabase
      .from("members")
      .select("id, branch_id, branches ( id, gym_id, gyms ( id, name ) )")
      .eq("user_id", user.id)
      .eq("status", "active"),
    typeof supabase.rpc === "function"
      ? supabase.rpc("get_member_receipt_workspaces_v1")
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (ownedAccountsRes.error || rawStaffRes.error || memberProfilesRes.error) {
    throw new Error("Unable to verify workspace access");
  }

  interface GymItem {
    id: string;
    name: string;
  }
  interface AccountWithGyms {
    id: string;
    gyms?: GymItem[] | GymItem | null;
  }
  interface StaffEntry {
    gym_id: string;
    role: string;
    gyms?: GymItem | null;
  }
  interface BranchInfo {
    id: string;
    gym_id: string;
    gyms?: { id: string; name: string } | null;
  }
  interface MemberItem {
    id: string;
    branch_id: string;
    branches?: BranchInfo | null;
  }

  const staffMap = new Map<string, StaffEntry>();

  const accounts = (ownedAccountsRes.data || []) as unknown as AccountWithGyms[];
  for (const acc of accounts) {
    let list: GymItem[] = [];
    if (Array.isArray(acc.gyms)) {
      list = acc.gyms;
    } else if (acc.gyms) {
      list = [acc.gyms];
    } else if (acc.id) {
      const { data: directGyms, error } = await supabase
        .from("gyms")
        .select("id, name")
        .eq("account_id", acc.id);
      if (error) throw new Error("Unable to verify owner workspaces");
      if (directGyms) {
        list = directGyms as GymItem[];
      }
    }
    list.forEach((g) => {
      staffMap.set(g.id, { gym_id: g.id, role: "owner", gyms: g });
    });
  }

  const staffItems = (rawStaffRes.data || []) as unknown as StaffEntry[];
  for (const item of staffItems) {
    if (!staffMap.has(item.gym_id)) {
      let gymData = item.gyms;
      if (!gymData) {
        const { data: directGym, error } = await supabase
          .from("gyms")
          .select("id, name")
          .eq("id", item.gym_id)
          .maybeSingle();
        if (error) throw new Error("Unable to verify staff workspace");
        gymData = directGym as GymItem | null;
      }
      staffMap.set(item.gym_id, {
        gym_id: item.gym_id,
        role: item.role,
        gyms: gymData,
      });
    }
  }

  const staffList = Array.from(staffMap.values());

  // Distinct member portals by gym_id (active -> dashboard; inactive -> receipts only; suspended -> excluded)
  const memberPortalMap = new Map<string, string>(); // gymId -> portal URL
  const memberList = (memberProfilesRes.data || []) as unknown as MemberItem[];
  for (const m of memberList) {
    const gymId = m.branches?.gym_id;
    if (gymId) {
      memberPortalMap.set(gymId, `/portal/${gymId}/dashboard`);
    }
  }
  const receiptWorkspaces = (receiptWorkspacesRes?.data || []) as Array<{
    gym_id?: string;
    member_status?: string;
  }>;
  for (const rw of receiptWorkspaces) {
    if (rw.gym_id && rw.member_status === "inactive" && !memberPortalMap.has(rw.gym_id)) {
      memberPortalMap.set(rw.gym_id, `/portal/${rw.gym_id}/payments`);
    }
  }

  const staffCount = staffList.length;
  const memberCount = memberPortalMap.size;
  const totalDestinations = staffCount + memberCount;

  // Single-workspace rule:
  // Exactly 1 staff gym and 0 member portals -> straight to staff dashboard
  if (staffCount === 1 && memberCount === 0) {
    return {
      path: `/app/${staffList[0].gym_id}/dashboard`,
      type: "staff",
    };
  }

  // Exactly 0 staff gyms and 1 member portal -> straight to member portal
  if (staffCount === 0 && memberCount === 1) {
    const portalPath = Array.from(memberPortalMap.values())[0];
    return {
      path: portalPath,
      type: "member",
    };
  }

  // Multiple workspaces (multiple staff, multiple members, or both) -> /select-workspace
  if (totalDestinations > 1) {
    return { path: "/select-workspace", type: "selector" };
  }

  // Zero workspaces found -> /onboarding
  return { path: "/onboarding", type: "onboarding" };
}
