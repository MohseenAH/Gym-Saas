"use client";

import { useState, useMemo, startTransition } from "react";
import { useRouter } from "next/navigation";
import { InviteStaffModal } from "@/components/staff/invite-staff-modal";
import {
  RevokeInvitationDialog,
  RevokeTargetInvitation,
} from "@/components/staff/revoke-invitation-dialog";
import { FilterPillBar } from "@/components/ui/filter-pill-bar";
import {
  UserPlus,
  ShieldCheck,
  Phone,
  Users,
  CheckCircle2,
  Mail,
  Layers,
  Search,
  Building2,
  ChevronRight,
  ChevronLeft,
  MoreHorizontal,
  UserX,
  UserCheck,
  Calendar,
  Link2Off,
  X,
  AlertCircle,
} from "lucide-react";
import { ROLE_LABELS, ROLE_HIERARCHY, StaffRole } from "@/lib/auth/roles";
import { toggleStaffStatusAction } from "@/lib/actions/invitations";
import { formatDate } from "@/lib/utils";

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
type InviteStatusFilter = "all" | "pending" | "revoked" | "expired";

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
    if (!isNaN(exp) && exp <= Date.now()) {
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
  if (role === "owner" || role === "partner") return "All Branches";
  if (!branchIds || branchIds.length === 0) {
    return branches.length <= 1 ? branches[0]?.name || "Main Branch" : "All Branches";
  }
  if (branches.length > 0 && branchIds.length >= branches.length) {
    return "All Branches";
  }
  const firstBranch = branches.find((b) => b.id === branchIds[0]);
  const firstName = firstBranch?.name || "Main Branch";
  if (branchIds.length === 1) return firstName;
  return `${firstName} + ${branchIds.length - 1}`;
}

function getRoleDisplayLabel(role: StaffRole): string {
  if (role === "staff") return "Front Desk";
  return ROLE_LABELS[role] || role;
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
  const inviteBranches =
    authorizedBranches && authorizedBranches.length > 0
      ? authorizedBranches
      : branches;

  const [modalOpen, setModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("staff");
  const [activeKpi, setActiveKpi] = useState<ActiveKpi>("total");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StaffStatusFilter>("all");
  const [inviteFilter, setInviteFilter] =
    useState<InviteStatusFilter>("pending");
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [revokedIds, setRevokedIds] = useState<Record<string, boolean>>({});
  const [revokeTarget, setRevokeTarget] =
    useState<RevokeTargetInvitation | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Merge optimistic revocation overrides cleanly
  const normalizedInvitations = useMemo(() => {
    return invitations.map((inv) => {
      const effective = revokedIds[inv.id]
        ? "revoked"
        : getEffectiveInviteStatus(inv);
      return { ...inv, effectiveStatus: effective };
    });
  }, [invitations, revokedIds]);

  // Independent KPI Totals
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

  // KPI Navigation Handlers (Fixed 2x2 mobile / 4x1 desktop)
  function handleSelectKpi(kpi: ActiveKpi) {
    setActiveKpi(kpi);
    setOpenMenuId(null);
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

  // Filtered Staff List (09-B)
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

  // Filtered Invitations List (09-C)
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

  const pageStart = activeItemsCount === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const pageEnd = Math.min(safePage * pageSize, activeItemsCount);

  async function handleToggleStatus(member: StaffMember) {
    if (togglingId) return;
    const nextStatus = member.status === "active" ? "suspended" : "active";
    setTogglingId(member.id);
    setActionFeedback(null);
    setOpenMenuId(null);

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
          err instanceof Error ? err.message : "Failed to update staff status.",
      });
    } finally {
      setTogglingId(null);
    }
  }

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

  function renderInviteStatusBadge(
    status: "pending" | "accepted" | "expired" | "revoked"
  ) {
    if (status === "pending") {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-amber-500/25">
          Pending
        </span>
      );
    }
    if (status === "accepted") {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25">
          Accepted
        </span>
      );
    }
    if (status === "revoked") {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/12 text-rose-700 dark:text-rose-400 border border-rose-500/25">
          Revoked
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-muted text-muted-foreground border border-border">
        Expired
      </span>
    );
  }

  return (
    <div className="space-y-3.5 sm:space-y-4 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary border border-primary/15 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-foreground tracking-tight truncate">
            Staff &amp; Access
          </h1>
        </div>

        {canInvite && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="h-11 w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-primary hover:bg-primary/90 text-primary-foreground text-sm font-bold shadow-xs transition-all active:scale-[0.98] cursor-pointer shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>Invite Staff</span>
          </button>
        )}
      </div>

      {/* Action Feedback Banner */}
      {actionFeedback && (
        <div
          role="status"
          className={`px-3.5 py-2.5 text-xs font-semibold rounded-xl flex items-center justify-between gap-2 border ${
            actionFeedback.type === "success"
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25"
              : "bg-destructive/10 text-destructive border-destructive/25"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {actionFeedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">{actionFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded-lg hover:bg-muted cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Compact Interactive KPI Grid
          Mobile: Fixed 2x2 (Row 1: Total Staff | Roles Assigned; Row 2: Active Staff | Pending Invitations)
          Desktop: Single 4-card horizontal row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-3">
        {/* 1. Total Staff */}
        <button
          type="button"
          onClick={() => handleSelectKpi("total")}
          aria-pressed={activeKpi === "total"}
          className={`min-h-[68px] sm:min-h-[76px] p-2.5 sm:p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 bg-card bg-gradient-to-br from-purple-50 via-purple-50/80 to-purple-100/50 dark:from-purple-500/[0.14] dark:via-purple-500/[0.09] dark:to-purple-500/[0.05] ${
            activeKpi === "total"
              ? "border-purple-500/70 ring-2 ring-purple-500/25"
              : "border-purple-200/90 dark:border-purple-500/25 hover:border-purple-400/60"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/20 flex items-center justify-center shrink-0">
              <Users className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] sm:text-[13px] font-semibold text-muted-foreground leading-tight">
                Total Staff
              </div>
              <div className="text-xl sm:text-2xl font-black text-foreground tabular-nums leading-tight mt-0.5">
                {totalStaffCount}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-purple-600/70 dark:text-purple-400/70 shrink-0" />
        </button>

        {/* 2. Roles Assigned */}
        <button
          type="button"
          onClick={() => handleSelectKpi("roles")}
          aria-pressed={activeKpi === "roles"}
          className={`min-h-[68px] sm:min-h-[76px] p-2.5 sm:p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 bg-card bg-gradient-to-br from-blue-50 via-blue-50/80 to-blue-100/50 dark:from-blue-500/[0.14] dark:via-blue-500/[0.09] dark:to-blue-500/[0.05] ${
            activeKpi === "roles"
              ? "border-blue-500/70 ring-2 ring-blue-500/25"
              : "border-blue-200/90 dark:border-blue-500/25 hover:border-blue-400/60"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/20 flex items-center justify-center shrink-0">
              <Layers className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] sm:text-[13px] font-semibold text-muted-foreground leading-tight">
                Roles Assigned
              </div>
              <div className="text-xl sm:text-2xl font-black text-foreground tabular-nums leading-tight mt-0.5">
                {distinctRolesCount}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-blue-600/70 dark:text-blue-400/70 shrink-0" />
        </button>

        {/* 3. Active Staff */}
        <button
          type="button"
          onClick={() => handleSelectKpi("active")}
          aria-pressed={activeKpi === "active"}
          className={`min-h-[68px] sm:min-h-[76px] p-2.5 sm:p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 bg-card bg-gradient-to-br from-emerald-50 via-emerald-50/80 to-emerald-100/50 dark:from-emerald-500/[0.14] dark:via-emerald-500/[0.09] dark:to-emerald-500/[0.05] ${
            activeKpi === "active"
              ? "border-emerald-500/70 ring-2 ring-emerald-500/25"
              : "border-emerald-200/90 dark:border-emerald-500/25 hover:border-emerald-400/60"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] sm:text-[13px] font-semibold text-muted-foreground leading-tight">
                Active Staff
              </div>
              <div className="text-xl sm:text-2xl font-black text-foreground tabular-nums leading-tight mt-0.5">
                {activeStaffCount}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-emerald-600/70 dark:text-emerald-400/70 shrink-0" />
        </button>

        {/* 4. Pending Invitations */}
        <button
          type="button"
          onClick={() => handleSelectKpi("pending")}
          aria-pressed={activeKpi === "pending"}
          className={`min-h-[68px] sm:min-h-[76px] p-2.5 sm:p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-2 bg-card bg-gradient-to-br from-amber-50 via-amber-50/80 to-amber-100/50 dark:from-amber-500/[0.14] dark:via-amber-500/[0.09] dark:to-amber-500/[0.05] ${
            activeKpi === "pending"
              ? "border-amber-500/70 ring-2 ring-amber-500/25"
              : "border-amber-200/90 dark:border-amber-500/25 hover:border-amber-400/60"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/20 flex items-center justify-center shrink-0">
              <Mail className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[12px] sm:text-[13px] font-semibold text-muted-foreground leading-tight">
                Pending Invitations
              </div>
              <div className="text-xl sm:text-2xl font-black text-foreground tabular-nums leading-tight mt-0.5">
                {pendingInvitesCount}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-600/70 dark:text-amber-400/70 shrink-0" />
        </button>
      </div>

      {/* Single Search + Single Contextual Filter Row */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-0 md:max-w-sm">
          <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            placeholder={
              viewMode === "staff"
                ? "Search staff (name, phone...)"
                : "Search invitations (phone, role...)"
            }
            aria-label={
              viewMode === "staff" ? "Search staff" : "Search invitations"
            }
            className="w-full h-11 pl-10 pr-9 rounded-xl border border-border bg-card text-sm text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-primary/30"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setSearchQuery("");
                setCurrentPage(1);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Contextual Segmented Filter */}
        {viewMode === "staff" ? (
          <div className="md:w-auto">
            <FilterPillBar
              ariaLabel="Filter staff by status"
              value={statusFilter}
              onChange={(val) => {
                setStatusFilter(val);
                setActiveKpi(val === "active" ? "active" : "total");
                setCurrentPage(1);
              }}
              items={[
                { id: "all", label: "All" },
                { id: "active", label: "Active" },
                { id: "suspended", label: "Suspended" },
              ]}
            />
          </div>
        ) : (
          <div className="md:w-auto">
            <FilterPillBar
              ariaLabel="Filter invitations by status"
              value={inviteFilter}
              onChange={(val) => {
                setInviteFilter(val);
                setCurrentPage(1);
              }}
              items={[
                { id: "all", label: "All" },
                { id: "pending", label: "Pending" },
                { id: "revoked", label: "Revoked" },
                { id: "expired", label: "Expired" },
              ]}
            />
          </div>
        )}
      </div>

      {/* =====================================================================
          09-B: STAFF LIST (Desktop Table + Mobile Cards)
         ===================================================================== */}
      {viewMode === "staff" && (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-card rounded-2xl border border-border shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-muted/40 border-b border-border font-bold uppercase tracking-wider text-muted-foreground text-[11px]">
                  <tr>
                    <th className="py-3.5 pl-5 pr-3">Staff Member</th>
                    <th className="py-3.5 px-3">Role</th>
                    <th className="py-3.5 px-3">Contact</th>
                    <th className="py-3.5 px-3">Branch Access</th>
                    <th className="py-3.5 px-3">Status</th>
                    {canManageStaff && (
                      <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-foreground">
                  {paginatedStaff.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canManageStaff ? 6 : 5}
                        className="py-12 text-center text-sm text-muted-foreground"
                      >
                        No staff members match the current filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedStaff.map((member) => {
                      const isSelf = member.userId === currentUserId;
                      const modifiable = canModifyStaffMember(member);
                      const branchSummary = summarizeBranchAccess(
                        member.branchIds,
                        branches,
                        member.role
                      );

                      return (
                        <tr
                          key={member.id}
                          className="hover:bg-muted/30 transition-colors"
                        >
                          <td className="py-3.5 pl-5 pr-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {member.profiles.avatar_url ? (
                                /* eslint-disable-next-line @next/next/no-img-element */
                                <img
                                  src={member.profiles.avatar_url}
                                  alt={member.profiles.full_name}
                                  className="w-9 h-9 rounded-full object-cover border border-border shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-full bg-primary/12 text-primary border border-primary/20 flex items-center justify-center font-bold text-xs shrink-0">
                                  {getInitials(member.profiles.full_name)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="font-bold text-foreground truncate">
                                  {member.profiles.full_name}
                                </div>
                                {isSelf && (
                                  <div className="text-[11px] font-semibold text-muted-foreground">
                                    You
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 px-3">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-muted text-foreground border border-border">
                              <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                              {getRoleDisplayLabel(member.role)}
                            </span>
                          </td>

                          <td className="py-3.5 px-3 text-xs text-muted-foreground">
                            {member.profiles.phone ? (
                              <span className="inline-flex items-center gap-1.5">
                                <Phone className="w-3.5 h-3.5 shrink-0" />
                                <span>{member.profiles.phone}</span>
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-xs text-muted-foreground font-medium">
                            {branchSummary}
                          </td>

                          <td className="py-3.5 px-3">
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                member.status === "active"
                                  ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25"
                                  : "bg-rose-500/12 text-rose-700 dark:text-rose-400 border border-rose-500/25"
                              }`}
                            >
                              {member.status === "active"
                                ? "Active"
                                : "Suspended"}
                            </span>
                          </td>

                          {canManageStaff && (
                            <td className="py-3.5 pl-3 pr-5 text-right">
                              {modifiable ? (
                                <div className="relative inline-block">
                                  <button
                                    type="button"
                                    aria-label={`Actions for ${member.profiles.full_name}`}
                                    disabled={togglingId === member.id}
                                    onClick={() =>
                                      setOpenMenuId((prev) =>
                                        prev === member.id ? null : member.id
                                      )
                                    }
                                    className="w-9 h-9 inline-flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                                  >
                                    <MoreHorizontal className="w-4 h-4" />
                                  </button>

                                  {openMenuId === member.id && (
                                    <>
                                      <div
                                        className="fixed inset-0 z-20"
                                        onClick={() => setOpenMenuId(null)}
                                      />
                                      <div className="absolute right-0 top-10 w-44 bg-popover text-popover-foreground border border-border rounded-2xl shadow-lg p-1.5 z-30 text-left text-xs font-semibold">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            handleToggleStatus(member)
                                          }
                                          className={`w-full h-10 flex items-center gap-2 px-3 rounded-xl cursor-pointer ${
                                            member.status === "active"
                                              ? "hover:bg-destructive/10 text-destructive"
                                              : "hover:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                          }`}
                                        >
                                          {member.status === "active" ? (
                                            <>
                                              <UserX className="w-4 h-4" />
                                              <span>Suspend Access</span>
                                            </>
                                          ) : (
                                            <>
                                              <UserCheck className="w-4 h-4" />
                                              <span>Reactivate</span>
                                            </>
                                          )}
                                        </button>
                                      </div>
                                    </>
                                  )}
                                </div>
                              ) : (
                                <span className="text-xs text-muted-foreground/50">
                                  —
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Compact Staff Cards */}
          <div className="md:hidden space-y-2.5">
            {paginatedStaff.length === 0 ? (
              <div className="bg-card p-6 rounded-2xl border border-border text-center text-xs text-muted-foreground">
                No staff members match the current filter.
              </div>
            ) : (
              paginatedStaff.map((member) => {
                const isSelf = member.userId === currentUserId;
                const modifiable = canModifyStaffMember(member);
                const branchSummary = summarizeBranchAccess(
                  member.branchIds,
                  branches,
                  member.role
                );
                const isMenuOpen = openMenuId === member.id;

                return (
                  <div
                    key={member.id}
                    className="bg-card border border-border rounded-2xl p-3 space-y-2 shadow-xs relative"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        {member.profiles.avatar_url ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={member.profiles.avatar_url}
                            alt={member.profiles.full_name}
                            className="w-10 h-10 rounded-full object-cover border border-border shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-primary/12 text-primary border border-primary/20 flex items-center justify-center font-bold text-xs shrink-0">
                            {getInitials(member.profiles.full_name)}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm font-bold text-foreground truncate">
                              {member.profiles.full_name}
                            </span>
                            {isSelf && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-muted text-muted-foreground shrink-0">
                                You
                              </span>
                            )}
                          </div>
                          <div className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground mt-0.5">
                            <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                            <span>{getRoleDisplayLabel(member.role)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            member.status === "active"
                              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-emerald-500/25"
                              : "bg-rose-500/12 text-rose-700 dark:text-rose-400 border border-rose-500/25"
                          }`}
                        >
                          {member.status === "active" ? "Active" : "Suspended"}
                        </span>

                        {modifiable && (
                          <div className="relative">
                            <button
                              type="button"
                              aria-label={`Actions for ${member.profiles.full_name}`}
                              aria-expanded={isMenuOpen}
                              disabled={togglingId === member.id}
                              onClick={() =>
                                setOpenMenuId((prev) =>
                                  prev === member.id ? null : member.id
                                )
                              }
                              className="w-11 h-11 -mr-1.5 inline-flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
                            >
                              <MoreHorizontal className="w-5 h-5" />
                            </button>

                            {isMenuOpen && (
                              <>
                                <div
                                  className="fixed inset-0 z-20"
                                  onClick={() => setOpenMenuId(null)}
                                />
                                <div className="absolute right-0 top-11 w-44 bg-popover text-popover-foreground border border-border rounded-2xl shadow-lg p-1.5 z-30 text-left text-xs font-semibold">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleStatus(member)}
                                    className={`w-full h-11 flex items-center gap-2 px-3 rounded-xl cursor-pointer ${
                                      member.status === "active"
                                        ? "hover:bg-destructive/10 text-destructive"
                                        : "hover:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                    }`}
                                  >
                                    {member.status === "active" ? (
                                      <>
                                        <UserX className="w-4 h-4" />
                                        <span>Suspend Access</span>
                                      </>
                                    ) : (
                                      <>
                                        <UserCheck className="w-4 h-4" />
                                        <span>Reactivate</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Contact & Branch Access Metadata */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pt-1 border-t border-border/60">
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 shrink-0" />
                        <span>{member.profiles.phone || "No phone"}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{branchSummary}</span>
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* =====================================================================
          09-C: PENDING INVITATIONS LIST (Desktop Table + Mobile Cards)
         ===================================================================== */}
      {viewMode === "invitations" && (
        <>
          {/* Desktop Table */}
          <div className="hidden md:block bg-card rounded-2xl border border-border shadow-xs overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="bg-muted/40 border-b border-border font-bold uppercase tracking-wider text-muted-foreground text-[11px]">
                  <tr>
                    <th className="py-3.5 pl-5 pr-3">Recipient (Phone)</th>
                    <th className="py-3.5 px-3">Assigned Role</th>
                    <th className="py-3.5 px-3">Branch Access</th>
                    <th className="py-3.5 px-3">Status</th>
                    <th className="py-3.5 px-3">Expires</th>
                    {canInvite && (
                      <th className="py-3.5 pl-3 pr-5 text-right">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border text-foreground">
                  {paginatedInvitations.length === 0 ? (
                    <tr>
                      <td
                        colSpan={canInvite ? 6 : 5}
                        className="py-12 text-center text-sm text-muted-foreground"
                      >
                        No invitations match the current filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedInvitations.map((inv) => {
                      const recipient = getInvitationRecipientLabel(inv);
                      const branchSummary = summarizeBranchAccess(
                        inv.branchIds,
                        branches,
                        inv.role
                      );
                      const isPending = inv.effectiveStatus === "pending";

                      return (
                        <tr
                          key={inv.id}
                          className="hover:bg-muted/30 transition-colors"
                        >
                          <td className="py-3.5 pl-5 pr-3 font-semibold text-foreground">
                            <span className="inline-flex items-center gap-2">
                              <Phone className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                              <span>{recipient}</span>
                            </span>
                          </td>
                          <td className="py-3.5 px-3">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-muted text-foreground border border-border">
                              <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                              {getRoleDisplayLabel(inv.role)}
                            </span>
                          </td>
                          <td className="py-3.5 px-3 text-xs text-muted-foreground font-medium">
                            {branchSummary}
                          </td>
                          <td className="py-3.5 px-3">
                            {renderInviteStatusBadge(inv.effectiveStatus)}
                          </td>
                          <td className="py-3.5 px-3 text-xs text-muted-foreground whitespace-nowrap">
                            <span className="inline-flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 shrink-0" />
                              <span>{formatDate(inv.expiresAt)}</span>
                            </span>
                          </td>
                          {canInvite && (
                            <td className="py-3.5 pl-3 pr-5 text-right">
                              {isPending ? (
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
                                  className="h-9 px-3 rounded-xl bg-destructive/10 hover:bg-destructive/20 text-destructive border border-destructive/20 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <Link2Off className="w-3.5 h-3.5" />
                                  <span>Revoke</span>
                                </button>
                              ) : (
                                <span className="text-xs text-muted-foreground/50">
                                  —
                                </span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Compact Invitation Cards */}
          <div className="md:hidden space-y-2.5">
            {paginatedInvitations.length === 0 ? (
              <div className="bg-card p-6 rounded-2xl border border-border text-center text-xs text-muted-foreground">
                No invitations match the current filter.
              </div>
            ) : (
              paginatedInvitations.map((inv) => {
                const recipient = getInvitationRecipientLabel(inv);
                const branchSummary = summarizeBranchAccess(
                  inv.branchIds,
                  branches,
                  inv.role
                );
                const isPending = inv.effectiveStatus === "pending";

                return (
                  <div
                    key={inv.id}
                    className="bg-card border border-border rounded-2xl p-3 space-y-2 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 text-sm font-bold text-foreground truncate">
                          <Phone className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                          <span className="truncate">{recipient}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-primary shrink-0" />
                            <span>{getRoleDisplayLabel(inv.role)}</span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{branchSummary}</span>
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {renderInviteStatusBadge(inv.effectiveStatus)}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span>Expires: {formatDate(inv.expiresAt)}</span>
                      </span>

                      {canInvite && isPending && (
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
                          className="h-10 px-3.5 rounded-xl bg-destructive/10 hover:bg-destructive/20 text-destructive border border-destructive/20 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Link2Off className="w-3.5 h-3.5" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* Pagination Footer (when > pageSize or multiple pages) */}
      {activeItemsCount > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1 text-xs text-muted-foreground">
          <div>
            Showing{" "}
            <strong className="text-foreground">
              {pageStart}–{pageEnd}
            </strong>{" "}
            of <strong className="text-foreground">{activeItemsCount}</strong>{" "}
            {viewMode === "staff" ? "staff" : "invitations"}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center gap-1 self-end sm:self-auto">
              <button
                type="button"
                aria-label="Previous page"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
                className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-border bg-card hover:bg-muted disabled:opacity-40 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter(
                  (p) =>
                    p === 1 ||
                    p === totalPages ||
                    (p >= safePage - 1 && p <= safePage + 1)
                )
                .map((p, idx, arr) => {
                  const prev = arr[idx - 1];
                  return (
                    <span key={p} className="flex items-center">
                      {prev && p - prev > 1 && (
                        <span className="px-1 text-muted-foreground">…</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setCurrentPage(p)}
                        className={`h-9 w-9 rounded-xl text-xs font-bold cursor-pointer ${
                          safePage === p
                            ? "bg-primary text-primary-foreground"
                            : "border border-border bg-card text-foreground hover:bg-muted"
                        }`}
                      >
                        {p}
                      </button>
                    </span>
                  );
                })}
              <button
                type="button"
                aria-label="Next page"
                disabled={safePage >= totalPages}
                onClick={() =>
                  setCurrentPage(Math.min(totalPages, safePage + 1))
                }
                className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-border bg-card hover:bg-muted disabled:opacity-40 cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* 09-D & 09-E: Invite Staff & Generated Link Dialog */}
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

      {/* 09-F: Revoke Invitation Confirmation Dialog */}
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
