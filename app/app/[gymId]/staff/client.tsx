"use client";

import { useState, useMemo, startTransition, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { InviteStaffModal } from "@/components/staff/invite-staff-modal";
import {
  RevokeInvitationDialog,
  RevokeTargetInvitation,
} from "@/components/staff/revoke-invitation-dialog";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { FormField } from "@/components/ui/form-field";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Edit2,
  Link2Off,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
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
type ActiveKpi = "total" | "active" | "pending";
type StaffChipFilter = "all" | "active" | "suspended" | StaffRole;
type InviteStatusFilter = "all" | "pending" | "accepted" | "expired" | "revoked";
type SemanticTone = "green" | "blue" | "amber" | "red" | "purple" | "neutral";

const TONE_VARS: Record<SemanticTone, CSSProperties> = {
  green: {
    "--tone": "var(--success-foreground)",
    "--tone-solid": "var(--success)",
    "--tone-bg": "var(--success-bg)",
    "--tone-edge": "var(--success-border)",
    "--tone-soft": "color-mix(in srgb, var(--success) 13%, var(--card))",
  } as CSSProperties,
  blue: {
    "--tone": "var(--info-foreground)",
    "--tone-solid": "var(--info)",
    "--tone-bg": "var(--info-bg)",
    "--tone-edge": "var(--info-border)",
    "--tone-soft": "color-mix(in srgb, var(--info) 13%, var(--card))",
  } as CSSProperties,
  amber: {
    "--tone": "var(--warning-foreground)",
    "--tone-solid": "var(--warning)",
    "--tone-bg": "var(--warning-bg)",
    "--tone-edge": "var(--warning-border)",
    "--tone-soft": "color-mix(in srgb, var(--warning) 14%, var(--card))",
  } as CSSProperties,
  red: {
    "--tone": "var(--destructive-foreground)",
    "--tone-solid": "var(--destructive)",
    "--tone-bg": "var(--destructive-bg)",
    "--tone-edge": "var(--destructive-border)",
    "--tone-soft": "color-mix(in srgb, var(--destructive) 13%, var(--card))",
  } as CSSProperties,
  purple: {
    "--tone": "var(--chart-4)",
    "--tone-solid": "var(--chart-4)",
    "--tone-bg": "color-mix(in srgb, var(--chart-4) 11%, var(--card))",
    "--tone-edge": "color-mix(in srgb, var(--chart-4) 30%, var(--border))",
    "--tone-soft": "color-mix(in srgb, var(--chart-4) 14%, var(--card))",
  } as CSSProperties,
  neutral: {
    "--tone": "var(--muted-foreground)",
    "--tone-solid": "var(--border-strong)",
    "--tone-bg": "var(--muted)",
    "--tone-edge": "var(--border)",
    "--tone-soft": "var(--muted)",
  } as CSSProperties,
};

const ASSIGNABLE_ROLE_LIST: Exclude<StaffRole, "owner">[] = [
  "partner",
  "manager",
  "staff",
  "trainer",
];

const STAFF_FILTER_CHIPS: Array<{ value: StaffChipFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
  { value: "owner", label: "Owner" },
  { value: "partner", label: "Partner" },
  { value: "manager", label: "Manager" },
  { value: "staff", label: "Front Desk" },
  { value: "trainer", label: "Trainer" },
];

const INVITE_FILTER_CHIPS: Array<{ value: InviteStatusFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "accepted", label: "Accepted" },
  { value: "expired", label: "Expired" },
  { value: "revoked", label: "Revoked" },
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

function getRoleTone(role: StaffRole): SemanticTone {
  switch (role) {
    case "owner":
    case "partner":
      return "amber";
    case "manager":
      return "blue";
    case "staff":
      return "green";
    case "trainer":
      return "purple";
    default:
      return "neutral";
  }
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

function StaffKpiTile({
  tone,
  label,
  value,
  badge,
  icon: Icon,
  active,
  onClick,
}: {
  tone: SemanticTone;
  label: string;
  value: number;
  badge: string;
  icon: typeof Users;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      style={{
        ...TONE_VARS[tone],
        background: "linear-gradient(135deg, var(--tone-bg) 0%, var(--card) 86%)",
        borderColor: active ? "var(--tone-solid)" : "var(--tone-edge)",
      }}
      className={`group relative isolate overflow-hidden flex flex-col justify-between gap-2 min-w-0 rounded-[14px] border p-2.5 sm:p-3.5 text-left shadow-[var(--shadow-card)] transition-all duration-150 ease-out motion-reduce:transition-none sm:hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)] active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
        active ? "ring-1 ring-inset ring-[var(--tone-solid)]/35" : ""
      }`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-3.5 h-[2px] opacity-85"
        style={{
          background: "linear-gradient(90deg, var(--tone-solid), transparent 82%)",
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-7 -bottom-10 w-24 h-24 rounded-full border opacity-[0.2] -z-10"
        style={{
          borderColor: "var(--tone-edge)",
          boxShadow:
            "0 0 0 12px color-mix(in srgb, var(--tone-edge) 16%, transparent)",
        }}
      />

      <div className="flex items-start justify-between gap-1.5 min-w-0">
        <span className="text-[11.5px] sm:text-[13px] font-semibold text-text-secondary leading-snug">
          {label}
        </span>
        <span
          className="hidden md:inline-flex w-[29px] h-[29px] rounded-[8px] border items-center justify-center shrink-0"
          style={{
            backgroundColor: "var(--tone-soft)",
            borderColor: "var(--tone-edge)",
            color: "var(--tone)",
          }}
          aria-hidden="true"
        >
          <Icon className="w-3.5 h-3.5" />
        </span>
      </div>

      <div className="text-[clamp(18px,4.8vw,23px)] sm:text-[25px] font-bold tracking-tight text-foreground leading-[1.12] tabular-nums">
        {value.toLocaleString("en-IN")}
      </div>

      <span
        className="self-start inline-flex items-center max-w-full rounded-full border px-1.5 sm:px-2 py-0.5 text-[11px] min-[390px]:text-[11.5px] sm:text-[12px] font-semibold leading-tight truncate"
        style={{
          backgroundColor: "var(--tone-soft)",
          borderColor: "var(--tone-edge)",
          color: "var(--tone)",
        }}
      >
        {badge}
      </span>
    </button>
  );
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
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [staffFilter, setStaffFilter] = useState<StaffChipFilter>("all");
  const [inviteFilter, setInviteFilter] = useState<InviteStatusFilter>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 12;

  const [detailTarget, setDetailTarget] = useState<
    | { kind: "staff"; member: StaffMember }
    | {
        kind: "invite";
        invitation: StaffInvitation & {
          effectiveStatus: "pending" | "accepted" | "expired" | "revoked";
        };
      }
    | null
  >(null);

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

  const branchSubtitle =
    branches.length === 1
      ? branches[0].name
      : branches.length > 1
        ? `All branches (${branches.length})`
        : "Workspace team";

  function handleSelectKpi(kpi: ActiveKpi) {
    setActiveKpi(kpi);
    setCurrentPage(1);
    setSearchQuery("");
    setExpandedCardId(null);

    if (kpi === "total") {
      setViewMode("staff");
      setStaffFilter("all");
    } else if (kpi === "active") {
      setViewMode("staff");
      setStaffFilter("active");
    } else if (kpi === "pending") {
      setViewMode("invitations");
      setInviteFilter("pending");
    }
  }

  const filteredStaff = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return staffList.filter((s) => {
      if (staffFilter === "active" || staffFilter === "suspended") {
        if (s.status !== staffFilter) return false;
      } else if (staffFilter !== "all" && s.role !== staffFilter) {
        return false;
      }
      if (!q) return true;
      const nameMatch = s.profiles.full_name.toLowerCase().includes(q);
      const phoneMatch = (s.profiles.phone || "").toLowerCase().includes(q);
      const emailMatch = (s.email || "").toLowerCase().includes(q);
      const roleMatch = getRoleDisplayLabel(s.role).toLowerCase().includes(q);
      return nameMatch || phoneMatch || emailMatch || roleMatch;
    });
  }, [staffList, staffFilter, searchQuery]);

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

  const hasActiveChipFilter =
    viewMode === "staff" ? staffFilter !== "all" : inviteFilter !== "all";

  return (
    <div className="space-y-3.5 sm:space-y-4 max-w-6xl mx-auto text-foreground min-w-0">
      {/* Header: Staff & team + branch subtitle | Invite staff */}
      <header className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[20px] sm:text-[23px] font-bold tracking-[-0.025em] text-foreground truncate leading-tight">
            Staff &amp; team
          </h1>
          <p className="text-[12.5px] font-medium text-muted-foreground truncate mt-0.5">
            {branchSubtitle}
          </p>
        </div>

        {canInvite && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="min-h-[38px] px-3.5 py-1.5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 shadow-[var(--shadow-card)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Invite staff</span>
          </button>
        )}
      </header>

      {/* Action Feedback Banner */}
      {actionFeedback && (
        <div
          role="status"
          className={`px-3.5 py-2.5 text-[12.5px] font-semibold rounded-[12px] flex items-center justify-between gap-2 border ${
            actionFeedback.type === "success"
              ? "bg-success-bg text-success-foreground border-success-border"
              : "bg-destructive-bg text-destructive-foreground border-destructive-border"
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {actionFeedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span className="break-words">{actionFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            aria-label="Dismiss notification"
            className="p-1 opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 3-Column Tinted KPI Cards */}
      <section
        aria-label="Staff summary metrics"
        className="grid grid-cols-3 gap-2 sm:gap-3"
      >
        <StaffKpiTile
          tone="blue"
          label="Total staff"
          value={totalStaffCount}
          badge="Team members"
          icon={Users}
          active={viewMode === "staff" && activeKpi === "total"}
          onClick={() => handleSelectKpi("total")}
        />
        <StaffKpiTile
          tone="green"
          label="Active staff"
          value={activeStaffCount}
          badge="With access"
          icon={UserCheck}
          active={viewMode === "staff" && activeKpi === "active"}
          onClick={() => handleSelectKpi("active")}
        />
        <StaffKpiTile
          tone="amber"
          label="Pending invites"
          value={pendingInvitesCount}
          badge="Awaiting reply"
          icon={UserPlus}
          active={viewMode === "invitations" && activeKpi === "pending"}
          onClick={() => handleSelectKpi("pending")}
        />
      </section>

      {!canManageStaff && !canInvite && (
        <div className="rounded-[12px] border border-info-border bg-info-bg text-info-foreground px-3.5 py-2.5 text-[12.5px] font-medium">
          Read-only view · Staff access management requires manager or owner permissions.
        </div>
      )}

      {/* Segmented Tabs: Team members | Invitations · count */}
      <nav
        role="tablist"
        aria-label="Staff sections"
        className="grid grid-cols-2 sm:inline-grid gap-[3px] p-[3px] min-h-[40px] rounded-[11px] border border-border bg-muted"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === "staff"}
          onClick={() => {
            setViewMode("staff");
            setActiveKpi(staffFilter === "active" ? "active" : "total");
            setExpandedCardId(null);
            setCurrentPage(1);
          }}
          className={`min-h-[34px] px-3 sm:px-4 rounded-[8px] text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-150 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            viewMode === "staff"
              ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
              : "text-muted-foreground hover:text-foreground border border-transparent"
          }`}
        >
          <span className="truncate">Team members</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === "invitations"}
          onClick={() => {
            setViewMode("invitations");
            setActiveKpi("pending");
            setExpandedCardId(null);
            setCurrentPage(1);
          }}
          className={`min-h-[34px] px-3 sm:px-4 rounded-[8px] text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all duration-150 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            viewMode === "invitations"
              ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
              : "text-muted-foreground hover:text-foreground border border-transparent"
          }`}
        >
          <span className="truncate">
            Invitations · {pendingInvitesCount}
          </span>
        </button>
      </nav>

      {/* Single-Row Search + Filters Toggle & Expandable Chips */}
      <div className="space-y-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
          <div className="relative min-w-0">
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              placeholder={
                viewMode === "staff"
                  ? "Name, phone or email"
                  : "Search email or phone"
              }
              aria-label={
                viewMode === "staff" ? "Search staff" : "Search invitations"
              }
              className="w-full h-[42px] pl-9 pr-8 rounded-[10px] border border-border-strong bg-card text-[13.5px] text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery("");
                  setCurrentPage(1);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((prev) => !prev)}
            className={`h-[42px] px-3.5 rounded-[10px] border text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              hasActiveChipFilter || filtersOpen
                ? "border-primary/50 bg-accent text-foreground"
                : "border-border-strong bg-card hover:bg-hover text-foreground"
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Filters</span>
            {hasActiveChipFilter && (
              <span
                className="w-2 h-2 rounded-full bg-primary shrink-0"
                aria-label="Active filter"
              />
            )}
          </button>
        </div>

        {filtersOpen && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter chips">
            {viewMode === "staff"
              ? STAFF_FILTER_CHIPS.map((chip) => {
                  const selected = staffFilter === chip.value;
                  return (
                    <button
                      key={chip.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setStaffFilter(chip.value);
                        setCurrentPage(1);
                      }}
                      className={`min-h-[32px] px-3 rounded-full border text-[12px] font-semibold transition-colors cursor-pointer ${
                        selected
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card border-border text-text-secondary hover:bg-hover hover:text-foreground"
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })
              : INVITE_FILTER_CHIPS.map((chip) => {
                  const selected = inviteFilter === chip.value;
                  return (
                    <button
                      key={chip.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setInviteFilter(chip.value);
                        setCurrentPage(1);
                      }}
                      className={`min-h-[32px] px-3 rounded-full border text-[12px] font-semibold transition-colors cursor-pointer ${
                        selected
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-card border-border text-text-secondary hover:bg-hover hover:text-foreground"
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
          </div>
        )}
      </div>

      {/* SECTION 1: EXPANDABLE TEAM MEMBER CARDS */}
      {viewMode === "staff" && (
        <>
          {paginatedStaff.length === 0 ? (
            <div className="rounded-[14px] border border-dashed border-border bg-card px-4 py-8 text-center shadow-[var(--shadow-card)] space-y-1">
              <p className="text-[14px] font-semibold text-foreground">
                No staff in this view.
              </p>
              <p className="text-[12.5px] text-muted-foreground">
                Try another status filter or search query.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] gap-2.5 items-start">
              {paginatedStaff.map((member) => {
                const isSelf = member.userId === currentUserId;
                const modifiable = canModifyStaffMember(member);
                const branchSummary = summarizeBranchAccess(
                  member.branchIds,
                  branches,
                  member.role
                );
                const isBusy = togglingId === member.id;
                const isOpen = expandedCardId === member.id;
                const statusTone: SemanticTone =
                  member.status === "active" ? "green" : "red";
                const roleTone = getRoleTone(member.role);

                return (
                  <article
                    key={member.id}
                    style={{
                      ...TONE_VARS[statusTone],
                      borderLeftColor: "var(--tone-solid)",
                      background: isOpen
                        ? "linear-gradient(120deg, var(--tone-bg), transparent 88%), var(--card)"
                        : undefined,
                    }}
                    className={`rounded-[13px] border border-l-[3px] bg-card shadow-[var(--shadow-card)] min-w-0 transition-[border-color,box-shadow,background] duration-150 motion-reduce:transition-none hover:shadow-[var(--shadow-elevated)] ${
                      isOpen
                        ? "border-[var(--tone-edge)]"
                        : "border-border hover:border-[var(--tone-edge)]"
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setExpandedCardId((prev) =>
                          prev === member.id ? null : member.id
                        )
                      }
                      className="w-full p-3 sm:p-3.5 text-left rounded-[12px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {member.profiles.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={member.profiles.avatar_url}
                            alt={member.profiles.full_name}
                            className="w-[38px] h-[38px] rounded-[11px] object-cover border border-border shrink-0"
                          />
                        ) : (
                          <span
                            style={{
                              backgroundColor: "var(--tone-soft)",
                              borderColor: "var(--tone-edge)",
                              color: "var(--tone)",
                            }}
                            className="w-[38px] h-[38px] rounded-[11px] border font-bold text-[12.5px] flex items-center justify-center shrink-0"
                          >
                            {getInitials(member.profiles.full_name)}
                          </span>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <h2 className="text-[14px] font-bold text-foreground truncate leading-snug">
                              {member.profiles.full_name}
                            </h2>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[11.5px] font-semibold leading-none shrink-0">
                                You
                              </span>
                            )}
                          </div>
                          <p className="text-[12px] text-muted-foreground truncate mt-0.5">
                            <span
                              style={{
                                color: TONE_VARS[roleTone][
                                  "--tone" as keyof CSSProperties
                                ] as string,
                              }}
                              className="font-semibold"
                            >
                              {getRoleDisplayLabel(member.role)}
                            </span>
                            {" · "}
                            <span>{branchSummary}</span>
                          </p>
                        </div>

                        <span
                          style={{
                            backgroundColor: "var(--tone-bg)",
                            borderColor: "var(--tone-edge)",
                            color: "var(--tone)",
                          }}
                          className="inline-flex items-center px-2 py-0.5 rounded-[7px] border text-[11.5px] font-semibold shrink-0"
                        >
                          {member.status === "active" ? "Active" : "Suspended"}
                        </span>

                        <ChevronDown
                          className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                            isOpen ? "rotate-180" : ""
                          }`}
                          aria-hidden="true"
                        />
                      </div>

                      <p className="pl-[48px] text-[12px] text-muted-foreground truncate mt-1.5 tabular-nums">
                        {member.profiles.phone || "No phone added"}
                      </p>
                    </button>

                    <div
                      inert={!isOpen ? true : undefined}
                      aria-hidden={!isOpen}
                      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
                        isOpen
                          ? "grid-rows-[1fr] opacity-100"
                          : "grid-rows-[0fr] opacity-0"
                      }`}
                    >
                      <div className="min-h-0 overflow-hidden">
                        <div className="border-t border-divider px-3 pb-3 pt-2.5 sm:px-3.5 sm:pb-3.5 space-y-2.5">
                          <div className="space-y-1 text-[12px] text-text-secondary">
                            <p className="truncate">
                              {[member.email, member.profiles.phone]
                                .filter(Boolean)
                                .join(" · ") || "No contact details recorded"}
                            </p>
                            {isMultiBranch && (
                              <p className="inline-flex items-center gap-1.5">
                                <Building2
                                  className="w-3.5 h-3.5 text-muted-foreground shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{branchSummary}</span>
                              </p>
                            )}
                            <p className="leading-snug text-muted-foreground">
                              {getRoleCapabilitiesSummary(member.role)}
                            </p>
                          </div>

                          {member.role === "owner" ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] border border-border bg-card-elevated text-[12px] font-medium text-muted-foreground">
                              <ShieldCheck
                                className="w-3.5 h-3.5 text-primary shrink-0"
                                aria-hidden="true"
                              />
                              <span>Owner access · Protected</span>
                            </span>
                          ) : modifiable ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openEditDialog(member)}
                                className="flex-1 min-w-[100px] min-h-[38px] px-2.5 rounded-[9px] border border-primary/30 bg-primary/10 hover:bg-primary/15 text-primary text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Edit2
                                  className="w-3.5 h-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Manage access</span>
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleToggleStatus(member)}
                                className={`flex-1 min-w-[88px] min-h-[38px] px-2.5 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                                  member.status === "active"
                                    ? "text-destructive-foreground"
                                    : "text-success-foreground"
                                }`}
                              >
                                {isBusy ? (
                                  <Loader2
                                    className="w-3.5 h-3.5 animate-spin"
                                    aria-hidden="true"
                                  />
                                ) : member.status === "active" ? (
                                  <>
                                    <UserX
                                      className="w-3.5 h-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>Suspend</span>
                                  </>
                                ) : (
                                  <>
                                    <UserCheck
                                      className="w-3.5 h-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>Reactivate</span>
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  setDetailTarget({ kind: "staff", member })
                                }
                                className="flex-1 min-w-[74px] min-h-[38px] px-2.5 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-foreground text-[12px] font-semibold inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                Details
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[12px] text-muted-foreground">
                                View only
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setDetailTarget({ kind: "staff", member })
                                }
                                className="min-h-[36px] px-3 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-foreground text-[12px] font-semibold inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                Details
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* SECTION 2: EXPANDABLE INVITATION CARDS */}
      {viewMode === "invitations" && (
        <>
          {paginatedInvitations.length === 0 ? (
            <div className="rounded-[14px] border border-dashed border-border bg-card px-4 py-8 text-center shadow-[var(--shadow-card)] space-y-1">
              <p className="text-[14px] font-semibold text-foreground">
                No invitations in this view.
              </p>
              <p className="text-[12.5px] text-muted-foreground">
                Invite a team member when you are ready.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] gap-2.5 items-start">
              {paginatedInvitations.map((inv) => {
                const recipient = getInvitationRecipientLabel(inv);
                const branchSummary = summarizeBranchAccess(
                  inv.branchIds,
                  branches,
                  inv.role
                );
                const isPending = inv.effectiveStatus === "pending";
                const isOpen = expandedCardId === inv.id;
                const roleTone = getRoleTone(inv.role);
                const statusTone: SemanticTone =
                  inv.effectiveStatus === "pending"
                    ? "amber"
                    : inv.effectiveStatus === "accepted"
                      ? "green"
                      : "red";
                const statusLabel =
                  inv.effectiveStatus === "pending"
                    ? "Pending"
                    : inv.effectiveStatus === "accepted"
                      ? "Accepted"
                      : inv.effectiveStatus === "revoked"
                        ? "Revoked"
                        : "Expired";

                return (
                  <article
                    key={inv.id}
                    style={{
                      ...TONE_VARS[statusTone],
                      borderLeftColor: "var(--tone-solid)",
                      background: isOpen
                        ? "linear-gradient(120deg, var(--tone-bg), transparent 88%), var(--card)"
                        : undefined,
                    }}
                    className={`rounded-[13px] border border-l-[3px] bg-card shadow-[var(--shadow-card)] min-w-0 transition-[border-color,box-shadow,background] duration-150 motion-reduce:transition-none hover:shadow-[var(--shadow-elevated)] ${
                      isOpen
                        ? "border-[var(--tone-edge)]"
                        : "border-border hover:border-[var(--tone-edge)]"
                    }`}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setExpandedCardId((prev) =>
                          prev === inv.id ? null : inv.id
                        )
                      }
                      className="w-full p-3 sm:p-3.5 text-left rounded-[12px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          style={{
                            backgroundColor: "var(--tone-soft)",
                            borderColor: "var(--tone-edge)",
                            color: "var(--tone)",
                          }}
                          className="w-[38px] h-[38px] rounded-[11px] border flex items-center justify-center shrink-0"
                          aria-hidden="true"
                        >
                          <UserPlus className="w-[17px] h-[17px]" />
                        </span>

                        <div className="min-w-0 flex-1">
                          <h2 className="text-[14px] font-bold text-foreground truncate leading-snug">
                            {recipient}
                          </h2>
                          <p className="text-[12px] text-muted-foreground truncate mt-0.5">
                            <span
                              style={{
                                color: TONE_VARS[roleTone][
                                  "--tone" as keyof CSSProperties
                                ] as string,
                              }}
                              className="font-semibold"
                            >
                              {getRoleDisplayLabel(inv.role)}
                            </span>
                            {" · "}
                            <span>{branchSummary}</span>
                          </p>
                        </div>

                        <span
                          style={{
                            backgroundColor: "var(--tone-bg)",
                            borderColor: "var(--tone-edge)",
                            color: "var(--tone)",
                          }}
                          className="inline-flex items-center px-2 py-0.5 rounded-[7px] border text-[11.5px] font-semibold shrink-0"
                        >
                          {statusLabel}
                        </span>

                        <ChevronDown
                          className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 motion-reduce:transition-none ${
                            isOpen ? "rotate-180" : ""
                          }`}
                          aria-hidden="true"
                        />
                      </div>

                      <p className="pl-[48px] text-[12px] text-muted-foreground truncate mt-1.5">
                        Created {formatDisplayDate(inv.createdAt)}
                      </p>
                    </button>

                    <div
                      inert={!isOpen ? true : undefined}
                      aria-hidden={!isOpen}
                      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ${
                        isOpen
                          ? "grid-rows-[1fr] opacity-100"
                          : "grid-rows-[0fr] opacity-0"
                      }`}
                    >
                      <div className="min-h-0 overflow-hidden">
                        <div className="border-t border-divider px-3 pb-3 pt-2.5 sm:px-3.5 sm:pb-3.5 space-y-2.5">
                          <p className="text-[12px] text-text-secondary">
                            {isPending ? "Expires" : "Closed / expiry"} ·{" "}
                            <strong className="font-semibold text-foreground">
                              {formatDisplayDate(inv.expiresAt)}
                            </strong>
                          </p>

                          {canInvite &&
                          isPending &&
                          canAssignRole(currentUserRole, inv.role) ? (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={rotating}
                                onClick={async () => {
                                  if (
                                    !window.confirm(
                                      "Replace the current invitation link? The old link will stop working."
                                    )
                                  )
                                    return;
                                  setRotating(true);
                                  try {
                                    const result =
                                      await resendStaffInvitationAction({
                                        gymId,
                                        invitationId: inv.id,
                                      });
                                    if (
                                      !result.inviteUrl ||
                                      !result.invitationId
                                    )
                                      window.alert(result.error);
                                    else {
                                      setRevokedIds((prev) => ({
                                        ...prev,
                                        [inv.id]: true,
                                      }));
                                      window.prompt(
                                        "Copy the replacement invitation link",
                                        result.inviteUrl
                                      );
                                      router.refresh();
                                    }
                                  } catch {
                                    window.alert(
                                      "Unable to confirm link replacement. Refresh before trying again."
                                    );
                                  } finally {
                                    setRotating(false);
                                  }
                                }}
                                className="flex-1 min-w-[84px] min-h-[38px] px-2.5 rounded-[9px] border border-primary/30 bg-primary/10 hover:bg-primary/15 text-primary text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <RefreshCw
                                  className="w-3.5 h-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Resend</span>
                              </button>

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
                                className="flex-1 min-w-[84px] min-h-[38px] px-2.5 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-destructive-foreground text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <Link2Off
                                  className="w-3.5 h-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Revoke</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  setDetailTarget({
                                    kind: "invite",
                                    invitation: inv,
                                  })
                                }
                                className="flex-1 min-w-[74px] min-h-[38px] px-2.5 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-foreground text-[12px] font-semibold inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                Details
                              </button>
                            </div>
                          ) : (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {canInvite && (
                                <button
                                  type="button"
                                  onClick={() => setModalOpen(true)}
                                  className="flex-1 min-w-[100px] min-h-[38px] px-2.5 rounded-[9px] border border-primary/30 bg-primary/10 hover:bg-primary/15 text-primary text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                                >
                                  <UserPlus
                                    className="w-3.5 h-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                  <span>New invite</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setDetailTarget({
                                    kind: "invite",
                                    invitation: inv,
                                  })
                                }
                                className="flex-1 min-w-[84px] min-h-[38px] px-2.5 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-foreground text-[12px] font-semibold inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                Details
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 pt-1 text-[12px] text-muted-foreground">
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
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next page"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage(Math.min(totalPages, safePage + 1))}
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-hover disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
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
          className="space-y-4 text-sm"
        >
          {editError && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-destructive-bg border border-destructive-border text-destructive-foreground text-xs font-medium"
            >
              {editError}
            </div>
          )}

          <FormField label="Role" htmlFor="staff-role-select">
            <select
              id="staff-role-select"
              value={editRoleValue}
              onChange={(e) =>
                setEditRoleValue(e.target.value as Exclude<StaffRole, "owner">)
              }
              aria-label="Role"
              className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              {assignableRoles.map((r) => (
                <option key={r} value={r} className="bg-popover text-popover-foreground">
                  {getRoleDisplayLabel(r)}
                </option>
              ))}
            </select>
          </FormField>

          <div className="rounded-lg border border-info-border bg-info-bg text-info-foreground p-3 text-xs">
            {getRoleCapabilitiesSummary(editRoleValue)}
          </div>

          {isMultiBranch && editingMember && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-foreground inline-flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
                  Branch access
                </span>
                {editRoleValue !== "partner" && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {editBranchIds.length} selected
                  </span>
                )}
              </div>

              {editRoleValue === "partner" ? (
                <p className="text-xs text-muted-foreground rounded-lg border border-border bg-muted p-2.5">
                  Partners automatically have access to all active branches.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-36 overflow-y-auto border border-border rounded-lg p-2 bg-muted/40">
                  {branches.map((b) => {
                    const checked = editBranchIds.includes(b.id);
                    return (
                      <label
                        key={b.id}
                        className={`flex items-center gap-2 px-2 py-1.5 rounded-md text-xs md:text-sm font-medium cursor-pointer transition-colors ${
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

      {/* Read-only Staff / Invitation Details Dialog */}
      <ResponsiveMemberDialog
        isOpen={Boolean(detailTarget)}
        onRequestClose={() => setDetailTarget(null)}
        title={
          detailTarget?.kind === "staff"
            ? detailTarget.member.profiles.full_name
            : detailTarget?.kind === "invite"
              ? getInvitationRecipientLabel(detailTarget.invitation)
              : "Details"
        }
        subtitle={
          detailTarget?.kind === "staff"
            ? getRoleDisplayLabel(detailTarget.member.role)
            : detailTarget?.kind === "invite"
              ? `Invitation · ${getRoleDisplayLabel(detailTarget.invitation.role)}`
              : ""
        }
        icon={
          detailTarget?.kind === "invite" ? (
            <UserPlus className="w-4 h-4" />
          ) : (
            <Users className="w-4 h-4" />
          )
        }
        maxWidthClass="md:max-w-[420px]"
        footer={
          <div className="flex justify-end w-full">
            <button
              type="button"
              onClick={() => setDetailTarget(null)}
              className="min-h-[40px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-[13px] font-semibold cursor-pointer"
            >
              Close
            </button>
          </div>
        }
      >
        {detailTarget?.kind === "staff" && (
          <dl className="space-y-2.5 text-[13px]">
            <div className="flex justify-between gap-3 py-1 border-b border-divider">
              <dt className="text-muted-foreground">Status</dt>
              <dd className="font-semibold text-foreground capitalize">
                {detailTarget.member.status}
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-1 border-b border-divider">
              <dt className="text-muted-foreground">Role</dt>
              <dd className="font-semibold text-foreground">
                {getRoleDisplayLabel(detailTarget.member.role)}
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-1 border-b border-divider">
              <dt className="text-muted-foreground">Branch access</dt>
              <dd className="font-semibold text-foreground text-right">
                {summarizeBranchAccess(
                  detailTarget.member.branchIds,
                  branches,
                  detailTarget.member.role
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-1 border-b border-divider">
              <dt className="text-muted-foreground">Phone</dt>
              <dd className="font-semibold text-foreground tabular-nums">
                {detailTarget.member.profiles.phone || "Not recorded"}
              </dd>
            </div>
            {detailTarget.member.email && (
              <div className="flex justify-between gap-3 py-1 border-b border-divider">
                <dt className="text-muted-foreground">Email</dt>
                <dd className="font-semibold text-foreground truncate">
                  {detailTarget.member.email}
                </dd>
              </div>
            )}
            <div className="pt-1">
              <dt className="text-muted-foreground text-[12px] mb-1">
                Permissions summary
              </dt>
              <dd className="text-[12.5px] text-text-secondary leading-relaxed">
                {getRoleCapabilitiesSummary(detailTarget.member.role)}
              </dd>
            </div>
          </dl>
        )}

        {detailTarget?.kind === "invite" && (
          <dl className="space-y-2.5 text-[13px]">
            <div className="flex justify-between gap-3 py-1 border-b border-divider">
              <dt className="text-muted-foreground">Status</dt>
              <dd className="font-semibold text-foreground capitalize">
                {detailTarget.invitation.effectiveStatus}
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-1 border-b border-divider">
              <dt className="text-muted-foreground">Role</dt>
              <dd className="font-semibold text-foreground">
                {getRoleDisplayLabel(detailTarget.invitation.role)}
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-1 border-b border-divider">
              <dt className="text-muted-foreground">Branch access</dt>
              <dd className="font-semibold text-foreground text-right">
                {summarizeBranchAccess(
                  detailTarget.invitation.branchIds,
                  branches,
                  detailTarget.invitation.role
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-1 border-b border-divider">
              <dt className="text-muted-foreground">Created</dt>
              <dd className="font-semibold text-foreground tabular-nums">
                {formatDisplayDate(detailTarget.invitation.createdAt)}
              </dd>
            </div>
            <div className="flex justify-between gap-3 py-1">
              <dt className="text-muted-foreground">
                {detailTarget.invitation.effectiveStatus === "pending"
                  ? "Expires"
                  : "Expiry"}
              </dt>
              <dd className="font-semibold text-foreground tabular-nums">
                {formatDisplayDate(detailTarget.invitation.expiresAt)}
              </dd>
            </div>
          </dl>
        )}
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
