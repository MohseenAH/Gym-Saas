import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { StaffClientView, StaffMember, StaffInvitation } from "./client";

interface PageProps {
  params: Promise<{ gymId: string }>;
}

export default async function StaffPage({ params }: PageProps) {
  const { gymId } = await params;
  const authContext = await getAuthorizedActionContext({ gymId });

  const supabase = await createClient();

  // Parallel fetch: staff members (with branch access & profile avatar) and invitations
  const [staffRes, invitationsRes] = await Promise.all([
    supabase
      .from("gym_users")
      .select(
        "id, user_id, role, status, profiles(full_name, phone, avatar_url), user_branch_access(branch_id)"
      )
      .eq("gym_id", gymId)
      .order("created_at", { ascending: true }),
    supabase
      .from("invitations")
      .select("id, role, email, phone, branch_ids, status, expires_at, created_at")
      .eq("gym_id", gymId)
      .eq("type", "staff")
      .order("created_at", { ascending: false }),
  ]);

  const gym = authContext.gym;
  const staffMembers = staffRes.data || [];
  const invitations = invitationsRes.data || [];
  const allBranches = authContext.branches || [];
  const authorizedBranches =
    authContext.accessibleBranches.length > 0
      ? authContext.accessibleBranches
      : allBranches;

  const canManageStaff = hasCapability(authContext.role, "staff:manage");
  const canInviteStaff = hasCapability(authContext.role, "invitations:manage");

  interface DbStaffMember {
    id: string;
    user_id: string;
    role: StaffMember["role"];
    status: StaffMember["status"];
    profiles?: {
      full_name?: string;
      phone?: string;
      avatar_url?: string | null;
    } | null;
    user_branch_access?: Array<{ branch_id: string }> | null;
  }

  const formattedStaff: StaffMember[] = (
    (staffMembers as unknown as DbStaffMember[]) || []
  ).map((s) => ({
    id: s.id,
    userId: s.user_id,
    role: s.role,
    status: s.status,
    branchIds: (s.user_branch_access || []).map((b) => b.branch_id),
    profiles: {
      full_name: s.profiles?.full_name || "Staff Member",
      phone: s.profiles?.phone || undefined,
      avatar_url: s.profiles?.avatar_url || null,
    },
  }));

  interface DbInvitation {
    id: string;
    role: StaffInvitation["role"];
    email: string;
    phone?: string | null;
    branch_ids?: string[] | null;
    status: StaffInvitation["status"];
    expires_at: string;
    created_at: string;
  }

  const formattedInvites: StaffInvitation[] = (
    (invitations as unknown as DbInvitation[]) || []
  ).map((inv) => ({
    id: inv.id,
    role: inv.role,
    email: inv.email,
    phone: inv.phone,
    branchIds: inv.branch_ids || [],
    status: inv.status,
    expiresAt: inv.expires_at,
    createdAt: inv.created_at,
  }));

  return (
    <StaffClientView
      gymId={gymId}
      gymName={gym?.name || "Our Gym"}
      currentUserId={authContext.userId}
      currentUserRole={authContext.role}
      staffList={formattedStaff}
      invitations={formattedInvites}
      branches={allBranches.map((b) => ({ id: b.id, name: b.name }))}
      authorizedBranches={authorizedBranches.map((b) => ({
        id: b.id,
        name: b.name,
      }))}
      canManageStaff={canManageStaff}
      canInviteStaff={canInviteStaff}
    />
  );
}
