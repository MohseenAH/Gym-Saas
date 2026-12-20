import { createClient, getCachedUser, CachedUser } from "@/lib/supabase/server";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface PersonaDestination {
  path: string;
  type: "staff" | "member" | "selector" | "onboarding" | "suspended" | "unavailable";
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

// Auth links may resume an invitation. Workspace paths must come from the
// current server-verified destinations, never from a supplied gym ID.
export function invitationTarget(value: string | null | undefined) {
  return isSafeInternalRedirect(value) && /^\/invite\/(staff|member)\/[A-Za-z0-9_-]+$/.test(value)
    ? value : null;
}

type Gym = { id: string; name: string; address?: string | null };
type Staff = { gym_id: string; role: string; gyms: Gym | null };
type Member = { id: string; branches: { gym_id: string; name: string; gyms: Gym | null } | null };
type Receipt = { gym_id: string; gym_name: string; member_status: string };

export async function loadWorkspaceAccess(supabase: SupabaseClient, userId: string) {
  const [owners, staff, members, receipts] = await Promise.all([
    supabase.from("accounts").select("id, gyms(id, name, address)").eq("owner_id", userId),
    supabase.from("gym_users").select("role, status, gym_id, gyms(id, name, address)").eq("user_id", userId),
    supabase.from("members").select("id, status, branches(gym_id, name, gyms(id, name))").eq("user_id", userId),
    supabase.rpc("get_member_receipt_workspaces_v1"),
  ]);
  if ([owners, staff, members, receipts].some(r => r.error || !Array.isArray(r.data))) {
    throw new Error("Unable to verify workspace access");
  }

  const byGym = new Map<string, Staff>();
  let restricted = false;
  for (const account of owners.data as unknown as { gyms: Gym[] | Gym | null }[]) {
    const gyms = Array.isArray(account.gyms) ? account.gyms : [account.gyms];
    for (const gym of gyms) {
      if (!gym?.id) throw new Error("Unable to verify owner access");
      byGym.set(gym.id, { gym_id: gym.id, role: "owner", gyms: gym });
    }
  }
  for (const row of staff.data as unknown as (Staff & { status: string })[]) {
    if (byGym.has(row.gym_id)) continue;
    // An owner role without the corresponding account cannot grant ownership.
    if (row.status !== "active" || !["manager", "partner", "trainer", "staff"].includes(row.role)) {
      restricted = true;
      continue;
    }
    if (!row.gym_id || row.gyms?.id !== row.gym_id) throw new Error("Unable to verify staff access");
    byGym.set(row.gym_id, row);
  }

  const portals = new Map<string, Member>();
  const archives = new Map<string, Receipt>();
  for (const row of members.data as unknown as (Member & { status: string })[]) {
    if (row.status !== "active") {
      restricted = true;
      continue;
    }
    const gymId = row.branches?.gym_id;
    if (!gymId) throw new Error("Unable to verify member access");
    portals.set(gymId, row);
  }
  // P1 excludes suspended portals and prefers active access over historical receipts.
  const active = new Set<string>();
  for (const row of receipts.data as Receipt[]) {
    if (!row.gym_id || !["active", "inactive"].includes(row.member_status)) {
      throw new Error("Unable to verify receipt access");
    }
    if (row.member_status === "active") {
      if (!portals.has(row.gym_id)) throw new Error("Unable to verify active portal");
      active.add(row.gym_id);
    } else if (!portals.has(row.gym_id)) archives.set(row.gym_id, row);
  }
  for (const gymId of portals.keys()) {
    if (!active.has(gymId)) {
      portals.delete(gymId);
      restricted = true;
    }
  }

  const staffRoles = [...byGym.values()];
  const validMemberPortals = [...portals.values()];
  const inactiveReceiptPortals = [...archives.values()];
  const destinations: PersonaDestination[] = [
    ...staffRoles.map(row => ({ type: "staff" as const, path: `/app/${row.gym_id}/dashboard` })),
    ...[...portals.keys()].map(id => ({ type: "member" as const, path: `/portal/${id}/dashboard` })),
    ...inactiveReceiptPortals.map(row => ({ type: "member" as const, path: `/portal/${row.gym_id}/payments` })),
  ];
  const destination: PersonaDestination = destinations.length > 1
    ? { type: "selector", path: "/select-workspace" }
    : destinations[0] ?? (restricted
      ? { type: "suspended", path: "/select-workspace" }
      : { type: "onboarding", path: "/onboarding" });
  return { destination, staffRoles, validMemberPortals, inactiveReceiptPortals };
}

export async function resolvePostLoginRedirect(
  client?: SupabaseClient,
  currentUser?: CachedUser | null
): Promise<PersonaDestination> {
  const user = currentUser !== undefined ? currentUser : await getCachedUser();
  if (!user) return { path: "/login", type: "onboarding" };
  try {
    return (await loadWorkspaceAccess(client ?? await createClient(), user.id)).destination;
  } catch {
    return { path: "/select-workspace?notice=unavailable", type: "unavailable" };
  }
}
