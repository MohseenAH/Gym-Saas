"use client";

import { useState, useMemo, startTransition } from "react";
import { useRouter } from "next/navigation";
import { InviteStaffModal } from "@/components/staff/invite-staff-modal";
import {
  RevokeInvitationDialog,
  RevokeTargetInvitation,
} from "@/components/staff/revoke-invitation-dialog";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit2,
  Layers,
  Link2Off,
  Loader2,
  Mail,
  Search,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";
import {
  ROLE_LABELS,
  ROLE_HIERARCHY,
  canAssignRole,
  StaffRole,
} from "@/lib/auth/roles";
import {
  toggleStaffStatusAction,
  updateStaffRoleAction,
  resendStaffInvitationAction,
} from "@/lib/actions/invitations";
import { formatDisplayDate } from "@/lib/member-form-utils";

export interface StaffMember {
  id: string;
  userId: string;
  role: StaffRole;
  status: "active" | "suspended";
  branchIds?: string[];
  profiles: {
    full_name: string;
    phone?: string;
    avatar_url?: string | null;
  };
  email?: string;
}

export interface StaffInvitation {
  id: string;
  role: StaffRole;
  email: string;
  phone?: string | null;
  branchIds?: string[];
  status: "pending" | "accepted" | "expired" | "revoked";
  expiresAt: string;
  createdAt: string;
}

interface Branch {
  id: string;
  name: string;
}

interface Props {
  gymId: string;
  gymName: string;
  currentUserId?: string;
  currentUserRole?: StaffRole;
  staffList: StaffMember[];
  invitations: StaffInvitation[];
  branches: Branch[];
  authorizedBranches?: Branch[];
  canManageStaff: boolean;
  canInviteStaff?: boolean;
}

type ViewMode = "staff" | "invitations";
type ActiveKpi = "total" | "roles" | "active" | "pending";
type StaffStatusFilter = "all" | "active" | "suspended";
type InviteStatusFilter = "all" | "pending" | "accepted" | "revoked" | "expired";

const ASSIGNABLE_ROLE_LIST: Exclude<StaffRole, "owner">[] = [
  "partner",
  "manager",
  "staff",
  "trainer",
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getEffectiveInviteStatus(
  inv: StaffInvitation
): "pending" | "accepted" | "expired" | "revoked" {
  if (inv.status === "pending") {
    const exp = new Date(inv.expiresAt).getTime();
    if (!Number.isNaN(exp) && exp <= Date.now()) {
      return "expired";
    }
  }
  return inv.status;
}

function getInvitationRecipientLabel(inv: StaffInvitation): string {
  if (inv.phone && inv.phone.trim()) return inv.phone.trim();
  if (inv.email && inv.email.endsWith("@wa.invite")) {
    return inv.email.replace("@wa.invite", "");
  }
  if (inv.email && inv.email.endsWith("@invite.local")) {
    return "Invitation Link";
  }
  return inv.email || "—";
}

function summarizeBranchAccess(
  branchIds: string[] | undefined,
  branches: Branch[],
  role?: StaffRole
): string {
  if (role === "owner" || role === "partner") return "All branches";
  const activeAssigned = (branchIds || []).filter((id) =>
    branches.some((b) => b.id === id)
  );
  if (branchIds && branchIds.length > 0 && activeAssigned.length === 0) {
    return "No active branch";
  }
  if (activeAssigned.length === 0) {
    return branches.length <= 1
      ? branches[0]?.name || "Main branch"
      : "All branches";
  }
  if (branches.length > 0 && activeAssigned.length >= branches.length) {
    return "All branches";
  }
  const firstBranch = branches.find((b) => b.id === activeAssigned[0]);
  const firstName = firstBranch?.name || "Main branch";
  if (activeAssigned.length === 1) return firstName;
  return `${firstName} + ${activeAssigned.length - 1}`;
}

function getRoleDisplayLabel(role: StaffRole): string {
  if (role === "staff") return "Front Desk";
  return ROLE_LABELS[role] || role;
}

function getRoleCapabilitiesSummary(role: StaffRole): string {
  switch (role) {
    case "owner":
      return "Full workspace control · billing, staff, branches & settings";
    case "partner":
      return "Full operational & financial reporting access";
    case "manager":
      return "Members, memberships, payments, expenses & check-ins";
    case "staff":
      return "Member registration, payments & daily check-ins";
    case "trainer":
      return "Member directory & daily attendance check-ins";
  }
}

export function StaffClientView({
  gymId,
  gymName,
  currentUserId,
  currentUserRole = "owner",
  staffList,
  invitations,
  branches,
  authorizedBranches,
  canManageStaff,
  canInviteStaff,
}: Props) {
  void gymName;
  const router = useRouter();
  const canInvite = canInviteStaff ?? canManageStaff;
  const isMultiBranch = branches.length > 1;
  const inviteBranches =
    authorizedBranches && authorizedBranches.length > 0
      ? authorizedBranches
      : branches;

  const [modalOpen, setModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("staff");
  const [activeKpi, setActiveKpi] = useState<ActiveKpi>("active");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StaffStatusFilter>("all");
  const [inviteFilter, setInviteFilter] =
    useState<InviteStatusFilter>("pending");
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 12;

  const [rotating, setRotating] = useState(false);
  const [revokedIds, setRevokedIds] = useState<Record<string, boolean>>({});
  const [revokeTarget, setRevokeTarget] =
    useState<RevokeTargetInvitation | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Edit Staff Role & Branch Access dialog state
  const [editingMember, setEditingMember] = useState<StaffMember | null>(null);
  const [editRoleValue, setEditRoleValue] =
    useState<Exclude<StaffRole, "owner">>("staff");
  const [editBranchIds, setEditBranchIds] = useState<string[]>([]);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const normalizedInvitations = useMemo(() => {
    return invitations.map((inv) => {
      const effective = revokedIds[inv.id]
        ? "revoked"
        : getEffectiveInviteStatus(inv);
      return { ...inv, effectiveStatus: effective };
    });
  }, [invitations, revokedIds]);

  const totalStaffCount = staffList.length;
  const distinctRolesCount = useMemo(
    () => new Set(staffList.map((s) => s.role)).size,
    [staffList]
  );
  const activeStaffCount = useMemo(
    () => staffList.filter((s) => s.status === "active").length,
    [staffList]
  );
  const pendingInvitesCount = useMemo(
    () =>
      normalizedInvitations.filter((i) => i.effectiveStatus === "pending")
        .length,
    [normalizedInvitations]
  );

  function handleSelectKpi(kpi: ActiveKpi) {
    setActiveKpi(kpi);
    setCurrentPage(1);
    setSearchQuery("");

    if (kpi === "total" || kpi === "roles") {
      setViewMode("staff");
      setStatusFilter("all");
    } else if (kpi === "active") {
      setViewMode("staff");
      setStatusFilter("active");
    } else if (kpi === "pending") {
      setViewMode("invitations");
      setInviteFilter("pending");
    }
  }

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staffList.filter((s) => {
      if (statusFilter !== "all" && s.status !== statusFilter) return false;
      if (!q) return true;
      const nameMatch = s.profiles.full_name.toLowerCase().includes(q);
      const phoneMatch = (s.profiles.phone || "").toLowerCase().includes(q);
      const roleMatch = getRoleDisplayLabel(s.role).toLowerCase().includes(q);
      return nameMatch || phoneMatch || roleMatch;
    });
  }, [staffList, statusFilter, searchQuery]);

  const filteredInvitations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return normalizedInvitations.filter((inv) => {
      if (inviteFilter !== "all" && inv.effectiveStatus !== inviteFilter) {
        return false;
      }
      if (!q) return true;
      const recipient = getInvitationRecipientLabel(inv).toLowerCase();
      const roleLabel = getRoleDisplayLabel(inv.role).toLowerCase();
      const branchSummary = summarizeBranchAccess(
        inv.branchIds,
        branches,
        inv.role
      ).toLowerCase();
      return (
        recipient.includes(q) ||
        roleLabel.includes(q) ||
        branchSummary.includes(q)
      );
    });
  }, [normalizedInvitations, inviteFilter, searchQuery, branches]);

  const activeItemsCount =
    viewMode === "staff" ? filteredStaff.length : filteredInvitations.length;
  const totalPages = Math.max(1, Math.ceil(activeItemsCount / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedStaff = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredStaff.slice(start, start + pageSize);
  }, [filteredStaff, safePage, pageSize]);

  const paginatedInvitations = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredInvitations.slice(start, start + pageSize);
  }, [filteredInvitations, safePage, pageSize]);

  const assignableRoles = useMemo(
    () =>
      ASSIGNABLE_ROLE_LIST.filter((r) => canAssignRole(currentUserRole, r)),
    [currentUserRole]
  );

  function canModifyStaffMember(member: StaffMember): boolean {
    if (!canManageStaff) return false;
    if (member.role === "owner") return false;
    if (member.userId === currentUserId) return false;
    if (
      currentUserRole !== "owner" &&
      ROLE_HIERARCHY[member.role] >= ROLE_HIERARCHY[currentUserRole]
    ) {
      return false;
    }
    return true;
  }

  async function handleToggleStatus(member: StaffMember) {
    if (togglingId || !canModifyStaffMember(member)) return;
    const nextStatus = member.status === "active" ? "suspended" : "active";
    setTogglingId(member.id);
    setActionFeedback(null);

    try {
      const res = await toggleStaffStatusAction({
        gymId,
        gymUserId: member.id,
        status: nextStatus,
      });

      if (!res.success) {
        setActionFeedback({
          type: "error",
          text: res.error || "Failed to update staff access.",
        });
      } else {
        setActionFeedback({
          type: "success",
          text: `${member.profiles.full_name} is now ${nextStatus}.`,
        });
        startTransition(() => router.refresh());
      }
    } catch (err: unknown) {
      setActionFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Failed to update staff status.",
      });
    } finally {
      setTogglingId(null);
    }
  }

  function openEditDialog(member: StaffMember) {
    if (!canModifyStaffMember(member)) return;
    setEditingMember(member);
    setEditRoleValue(
      member.role === "owner" ? assignableRoles[0] || "staff" : member.role
    );
    const activeBranchIds = new Set(branches.map((b) => b.id));
    const currentAssigned = (member.branchIds || []).filter((id) =>
      activeBranchIds.has(id)
    );
    // A missing assignment must never preselect all branches.
    setEditBranchIds(currentAssigned);
    setEditError(null);
  }

  function handleToggleEditBranch(branchId: string) {
    setEditBranchIds((prev) =>
      prev.includes(branchId)
        ? prev.filter((id) => id !== branchId)
        : [...prev, branchId]
    );
    if (editError) setEditError(null);
  }

  async function handleSaveRole(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMember || editSubmitting) return;
    if (
      isMultiBranch &&
      editRoleValue !== "partner" &&
      editBranchIds.length === 0
    ) {
      setEditError("Select at least one branch.");
      return;
    }

    setEditSubmitting(true);
    setEditError(null);

    try {
      const res = await updateStaffRoleAction({
        gymId,
        gymUserId: editingMember.id,
        newRole: editRoleValue,
        branchIds: isMultiBranch ? editBranchIds : undefined,
      });

      if (!res.success) {
        setEditError(res.error || "Failed to update staff access.");
        setEditSubmitting(false);
        return;
      }

      setEditSubmitting(false);
      setActionFeedback({
        type: "success",
        text: isMultiBranch
          ? `Updated ${editingMember.profiles.full_name}'s role & branch access.`
          : `Updated ${editingMember.profiles.full_name}'s role to ${getRoleDisplayLabel(
              editRoleValue
            )}.`,
      });
      setEditingMember(null);
      startTransition(() => router.refresh());
    } catch (err: unknown) {
      setEditError(
        err instanceof Error ? err.message : "Failed to update staff role."
      );
      setEditSubmitting(false);
    }
  }

  function renderInviteStatusBadge(
    status: "pending" | "accepted" | "expired" | "revoked"
  ) {
    if (status === "pending") {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-warning-bg text-warning-foreground border border-warning-border">
          Pending
        </span>
      );
    }
    if (status === "accepted") {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-success-bg text-success-foreground border border-success-border">
          Accepted
        </span>
      );
    }
    if (status === "revoked") {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-destructive-bg text-destructive-foreground border border-destructive-border">
          Revoked
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-muted text-muted-foreground border border-border">
        Expired
      </span>
    );
  }

  return (
    <div className="space-y-4 max-w-6xl mx-auto text-foreground">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Users className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
            Staff &amp; Invitations
          </h1>
        </div>

        {canInvite && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <UserPlus className="w-4 h-4 shrink-0" />
            <span>Invite staff</span>
          </button>
        )}
      </div>

      {/* Action Feedback Banner */}
      {actionFeedback && (
        <div
          role="status"
          className={`px-3.5 py-2.5 text-xs font-semibold rounded-[var(--radius)] flex items-center justify-between gap-2 border ${
            actionFeedback.type === "success"
              ? "bg-success-bg text-success-foreground border-success-border"
              : "bg-destructive-bg text-destructive-foreground border-destructive-border"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {actionFeedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="break-words">{actionFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            aria-label="Dismiss notification"
            className="p-1 opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact Solid KPI Grid */}
      <KpiGrid columns="4" ariaLabel="Staff summary metrics">
        <KpiCard
          solid
          density="responsive"
          label="Active staff"
          value={activeStaffCount}
          variant="green"
          icon={<CheckCircle2 />}
          subtext="Includes owner"
          active={viewMode === "staff" && activeKpi === "active"}
          onClick={() => handleSelectKpi("active")}
        />
        <KpiCard
          solid
          density="responsive"
          label="Pending invites"
          value={pendingInvitesCount}
          variant="amber"
          icon={<Mail />}
          active={viewMode === "invitations" && activeKpi === "pending"}
          onClick={() => handleSelectKpi("pending")}
        />
        <KpiCard
          solid
          density="responsive"
          label="Total staff"
          value={totalStaffCount}
          variant="slate"
          icon={<Users />}
          active={viewMode === "staff" && activeKpi === "total"}
          onClick={() => handleSelectKpi("total")}
        />
        <KpiCard
          solid
          density="responsive"
          label="Roles assigned"
          value={distinctRolesCount}
          variant="blue"
          icon={<Layers />}
          active={viewMode === "staff" && activeKpi === "roles"}
          onClick={() => handleSelectKpi("roles")}
        />
      </KpiGrid>

      {!canManageStaff && !canInvite && (
        <div className="rounded-[var(--radius)] border border-info-border bg-info-bg text-info-foreground px-3.5 py-2.5 text-xs font-medium">
          Read-only view · Staff access management requires manager or owner
          permissions.
        </div>
      )}

      {/* Pilltabs: Staff | Invitations */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <nav
          role="tablist"
          aria-label="Staff sections"
          className="inline-flex p-1 rounded-[var(--radius)] border border-border bg-muted gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "staff"}
            onClick={() => {
              setViewMode("staff");
              setCurrentPage(1);
            }}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              viewMode === "staff"
                ? "bg-card text-foreground shadow-[var(--shadow-card)]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Users className="w-3.5 h-3.5 shrink-0" />
            <span>Staff ({staffList.length})</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "invitations"}
            onClick={() => {
              setViewMode("invitations");
              setCurrentPage(1);
            }}
            className={`min-h-[36px] px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              viewMode === "invitations"
                ? "bg-card text-foreground shadow-[var(--shadow-card)]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Mail className="w-3.5 h-3.5 shrink-0" />
            <span>Invitations ({normalizedInvitations.length})</span>
          </button>
        </nav>

        {/* Search & Status Filter */}
        <div className="flex items-center gap-2 flex-1 sm:flex-initial sm:min-w-[320px]">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder={
                viewMode === "staff"
                  ? "Search name, phone, or role..."
                  : "Search recipient, role..."
              }
              aria-label={
                viewMode === "staff" ? "Search staff" : "Search invitations"
              }
              className="w-full min-h-[38px] pl-9 pr-8 rounded-lg border border-input bg-input-bg text-xs text-foreground placeholder:text-muted-foreground"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery("");
                  setCurrentPage(1);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {viewMode === "staff" ? (
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as StaffStatusFilter);
                setCurrentPage(1);
              }}
              aria-label="Filter staff by status"
              className="min-h-[38px] px-2.5 rounded-lg border border-input bg-input-bg text-xs font-semibold text-foreground"
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="suspended">Suspended</option>
            </select>
          ) : (
            <select
              value={inviteFilter}
              onChange={(e) => {
                setInviteFilter(e.target.value as InviteStatusFilter);
                setCurrentPage(1);
              }}
              aria-label="Filter invitations by status"
              className="min-h-[38px] px-2.5 rounded-lg border border-input bg-input-bg text-xs font-semibold text-foreground"
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="accepted">Accepted</option>
              <option value="expired">Expired</option>
              <option value="revoked">Revoked</option>
            </select>
          )}
        </div>
      </div>

      {/* SECTION 1: COMPACT STAFF CARDS */}
      {viewMode === "staff" && (
        <>
          {paginatedStaff.length === 0 ? (
            <div className="rounded-[var(--radius)] border border-border bg-card p-8 text-center shadow-[var(--shadow-card)] space-y-1">
              <p className="text-sm font-bold text-foreground">
                No matching staff
              </p>
              <p className="text-xs text-muted-foreground">
                Try another status filter or search query.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 items-start">
              {paginatedStaff.map((member) => {
                const isSelf = member.userId === currentUserId;
                const modifiable = canModifyStaffMember(member);
                const branchSummary = summarizeBranchAccess(
                  member.branchIds,
                  branches,
                  member.role
                );
                const isBusy = togglingId === member.id;

                return (
                  <article
                    key={member.id}
                    className="rounded-[var(--radius)] border border-border bg-card p-3.5 shadow-[var(--shadow-card)] flex flex-col justify-between gap-2.5 min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {member.profiles.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={member.profiles.avatar_url}
                            alt={member.profiles.full_name}
                            className="w-9 h-9 rounded-full object-cover border border-border shrink-0"
                          />
                        ) : (
                          <span className="w-9 h-9 rounded-full bg-accent text-accent-foreground border border-border font-bold text-xs flex items-center justify-center shrink-0">
                            {getInitials(member.profiles.full_name)}
                          </span>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h2 className="text-sm font-bold text-foreground truncate">
                              {member.profiles.full_name}
                            </h2>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-muted text-muted-foreground shrink-0">
                                You
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">
                            {member.profiles.phone || "No phone"}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-semibold border shrink-0 ${
                          member.status === "active"
                            ? "bg-success-bg text-success-foreground border-success-border"
                            : "bg-destructive-bg text-destructive-foreground border-destructive-border"
                        }`}
                      >
                        {member.status === "active" ? "Active" : "Suspended"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-muted text-foreground border border-border font-semibold text-[11px]">
                        <ShieldCheck className="w-3 h-3 text-primary shrink-0" />
                        <span>{getRoleDisplayLabel(member.role)}</span>
                      </span>
                      {isMultiBranch && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-muted text-muted-foreground border border-border text-[11px]">
                          <Building2 className="w-3 h-3 shrink-0" />
                          <span>{branchSummary}</span>
                        </span>
                      )}
                    </div>

                    <p className="text-[11px] text-muted-foreground leading-snug">
                      {getRoleCapabilitiesSummary(member.role)}
                    </p>

                    <div className="pt-2 border-t border-divider">
                      {member.role === "owner" ? (
                        <span className="text-[11px] text-muted-foreground">
                          Workspace owner · protected account
                        </span>
                      ) : modifiable ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openEditDialog(member)}
                            className="flex-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Edit2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Edit role</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleStatus(member)}
                            className={`flex-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                              member.status === "active"
                                ? "text-destructive-foreground"
                                : "text-success-foreground"
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : member.status === "active" ? (
                              <>
                                <UserX className="w-3.5 h-3.5 shrink-0" />
                                <span>Suspend</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="w-3.5 h-3.5 shrink-0" />
                                <span>Restore</span>
                              </>
                            )}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">
                          View only
                        </span>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* SECTION 2: COMPACT INVITATION CARDS */}
      {viewMode === "invitations" && (
        <>
          {paginatedInvitations.length === 0 ? (
            <div className="rounded-[var(--radius)] border border-border bg-card p-8 text-center shadow-[var(--shadow-card)] space-y-1">
              <p className="text-sm font-bold text-foreground">No invitations</p>
              <p className="text-xs text-muted-foreground">
                Invite a team member when you are ready.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 items-start">
              {paginatedInvitations.map((inv) => {
                const recipient = getInvitationRecipientLabel(inv);
                const branchSummary = summarizeBranchAccess(
                  inv.branchIds,
                  branches,
                  inv.role
                );
                const isPending = inv.effectiveStatus === "pending";

                return (
                  <article
                    key={inv.id}
                    className="rounded-[var(--radius)] border border-border bg-card p-3.5 shadow-[var(--shadow-card)] flex flex-col justify-between gap-2.5 min-w-0"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="w-9 h-9 rounded-full bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                          <Mail className="w-4 h-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h2 className="text-sm font-bold text-foreground truncate">
                            {recipient}
                          </h2>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">
                            Invited as {getRoleDisplayLabel(inv.role)}
                          </p>
                        </div>
                      </div>

                      {renderInviteStatusBadge(inv.effectiveStatus)}
                    </div>

                    {isMultiBranch && (
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Building2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{branchSummary}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="text-[11px] text-muted-foreground block">
                          Invited on
                        </span>
                        <strong className="font-semibold text-foreground">
                          {formatDisplayDate(inv.createdAt)}
                        </strong>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[11px] text-muted-foreground block">
                          Expires
                        </span>
                        <strong className="font-semibold text-foreground">
                          {formatDisplayDate(inv.expiresAt)}
                        </strong>
                      </div>
                    </div>

                    {canInvite && isPending && canAssignRole(currentUserRole, inv.role) && (
                      <div className="pt-2 border-t border-divider">
                        <button type="button" disabled={rotating}
                          className="mr-4 text-xs font-semibold"
                          onClick={async () => {
                            if (!window.confirm("Replace the current invitation link? The old link will stop working.")) return;
                            setRotating(true);
                            try {
                              const result = await resendStaffInvitationAction({ gymId, invitationId: inv.id });
                              if (!result.inviteUrl || !result.invitationId) window.alert(result.error);
                              else {
                                setRevokedIds(prev => ({ ...prev, [inv.id]: true }));
                                window.prompt("Copy the replacement invitation link", result.inviteUrl);
                                router.refresh();
                              }
                            } catch {
                              window.alert("Unable to confirm link replacement. Refresh before trying again.");
                            } finally {
                              setRotating(false);
                            }
                          }}>Regenerate link</button>
                        <button
                          type="button"
                          onClick={() =>
                            setRevokeTarget({
                              id: inv.id,
                              recipientLabel: recipient,
                              role: inv.role,
                              branchSummary,
                              statusLabel: "Pending Invitation",
                              expiresAt: inv.expiresAt,
                            })
                          }
                          className="w-full min-h-[36px] px-3 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-destructive-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Link2Off className="w-3.5 h-3.5 shrink-0" />
                          <span>Revoke invite</span>
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
          <span>
            Page <strong className="text-foreground">{safePage}</strong> of{" "}
            <strong className="text-foreground">{totalPages}</strong>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label="Previous page"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-hover disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Next page"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage(Math.min(totalPages, safePage + 1))}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-hover disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Edit Staff Role Dialog */}
      <ResponsiveMemberDialog
        isOpen={Boolean(editingMember)}
        onRequestClose={() => {
          if (!editSubmitting) setEditingMember(null);
        }}
        preventClose={editSubmitting}
        title="Edit staff role"
        subtitle={editingMember?.profiles.full_name || ""}
        icon={<ShieldCheck className="w-4 h-4" />}
        maxWidthClass="md:max-w-[440px]"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <button
              type="button"
              disabled={editSubmitting}
              onClick={() => setEditingMember(null)}
              className="min-h-[40px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="edit-staff-role-form"
              disabled={editSubmitting}
              className="min-h-[40px] px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {editSubmitting && (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              )}
              <span>Save changes</span>
            </button>
          </div>
        }
      >
        <form
          id="edit-staff-role-form"
          onSubmit={handleSaveRole}
          className="space-y-3 text-xs"
        >
          {editError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-destructive-bg border border-destructive-border text-destructive-foreground font-semibold"
            >
              {editError}
            </div>
          )}

          <div>
            <label
              htmlFor="staff-role-select"
              className="block font-semibold text-foreground mb-1"
            >
              Role
            </label>
            <select
              id="staff-role-select"
              value={editRoleValue}
              onChange={(e) =>
                setEditRoleValue(e.target.value as Exclude<StaffRole, "owner">)
              }
              className="w-full min-h-[40px] px-3 rounded-lg border border-input bg-input-bg text-foreground"
            >
              {assignableRoles.map((r) => (
                <option key={r} value={r}>
                  {getRoleDisplayLabel(r)}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg border border-info-border bg-info-bg text-info-foreground p-3 text-xs">
            {getRoleCapabilitiesSummary(editRoleValue)}
          </div>

          {isMultiBranch && editingMember && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground inline-flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
                  Branch Access
                </span>
                {editRoleValue !== "partner" && (
                  <span className="text-[11px] text-muted-foreground">
                    {editBranchIds.length} selected
                  </span>
                )}
              </div>

              {editRoleValue === "partner" ? (
                <p className="text-[11px] text-muted-foreground rounded-lg border border-border bg-muted p-2.5">
                  Partners automatically have access to all active branches.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto border border-border rounded-lg p-2 bg-muted/40">
                  {branches.map((b) => {
                    const checked = editBranchIds.includes(b.id);
                    return (
                      <label
                        key={b.id}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                          checked
                            ? "bg-primary/10 text-foreground"
                            : "text-muted-foreground hover:bg-muted"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => handleToggleEditBranch(b.id)}
                          className="h-4 w-4 rounded border-border accent-primary cursor-pointer shrink-0"
                        />
                        <span className="truncate">{b.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </form>
      </ResponsiveMemberDialog>

      {/* Invite Staff & Generated Link Dialog */}
      <InviteStaffModal
        gymId={gymId}
        branches={inviteBranches}
        currentUserRole={currentUserRole}
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        onSuccess={() => {
          setActionFeedback({
            type: "success",
            text: "Staff invitation link generated.",
          });
        }}
      />

      {/* Revoke Invitation Confirmation Dialog */}
      <RevokeInvitationDialog
        gymId={gymId}
        invitation={revokeTarget}
        onClose={() => setRevokeTarget(null)}
        onRevoked={(invId) => {
          setRevokedIds((prev) => ({ ...prev, [invId]: true }));
          setActionFeedback({
            type: "success",
            text: "Invitation revoked. The link is no longer valid.",
          });
        }}
      />
    </div>
  );
}
