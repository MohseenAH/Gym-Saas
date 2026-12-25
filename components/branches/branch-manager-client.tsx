"use client";

import { setPreferenceCookie } from "@/lib/preference-cookie";
import { useState, useMemo, useId, startTransition, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  Plus,
  Users,
  Search,
  AlertTriangle,
  Edit2,
  ArrowLeftRight,
  ShieldCheck,
  SlidersHorizontal,
  Archive,
  RotateCcw,
  Loader2,
  Lock,
  ChevronDown,
  CheckCircle2,
  X,
} from "lucide-react";
import { BranchFormDialog } from "@/components/branches/branch-form-dialog";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import { updateBranchAction } from "@/lib/actions/branches";

export interface BranchItem {
  id: string;
  name: string;
  address?: string | null;
  city?: string | null;
  isActive: boolean;
  isMain?: boolean;
  memberCount: number;
  activeMemberCount: number;
  staffCount: number;
  managerName?: string | null;
  monthlyCollections?: number | null;
  pendingVerificationsCount: number;
}

interface BranchManagerClientProps {
  gymId: string;
  branches: BranchItem[];
  currentBranchId?: string | null;
  canManageBranches: boolean;
  canViewFinancials: boolean;
}

type BranchFilter = "all" | "active" | "archived" | "attention";
type SemanticTone = "green" | "blue" | "amber" | "red";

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
};

function BranchKpiTile({
  tone,
  label,
  value,
  badge,
  icon: Icon,
  active = false,
  onClick,
}: {
  tone: SemanticTone;
  label: string;
  value: number;
  badge: string;
  icon: typeof Building2;
  active?: boolean;
  onClick?: () => void;
}) {
  const sharedClass = `group relative isolate overflow-hidden flex flex-col justify-between gap-1.5 sm:gap-2 min-w-0 w-full rounded-[14px] border p-2.5 sm:p-3.5 lg:px-4 lg:py-3.5 text-left shadow-[var(--shadow-card)] transition-all duration-150 ease-out motion-reduce:transition-none ${
    onClick
      ? "sm:hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)] active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      : ""
  } ${active ? "ring-1 ring-inset ring-[var(--tone-solid)]" : ""}`;

  const body = (
    <>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-3 h-[2px] opacity-85"
        style={{
          background: "linear-gradient(90deg, var(--tone-solid), transparent 82%)",
        }}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-7 -bottom-10 w-24 h-24 rounded-full border opacity-[0.22] -z-10"
        style={{
          borderColor: "var(--tone-edge)",
          boxShadow: "0 0 0 12px color-mix(in srgb, var(--tone-edge) 18%, transparent)",
        }}
      />

      <div className="flex items-start justify-between gap-1.5 min-w-0">
        <span className="text-[12px] sm:text-[13px] font-semibold text-text-secondary leading-snug truncate">
          {label}
        </span>
        <span
          className="hidden md:inline-flex w-[30px] h-[30px] rounded-[8px] border items-center justify-center shrink-0"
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

      <div className="text-[clamp(18px,5vw,22px)] sm:text-[25px] font-bold tracking-tight text-foreground leading-[1.1] tabular-nums">
        {value.toLocaleString("en-IN")}
      </div>

      <span
        className="inline-flex items-center self-start max-w-full rounded-full border px-1.5 sm:px-2 py-0.5 text-[11.5px] sm:text-[12px] font-semibold leading-tight truncate tabular-nums"
        style={{
          backgroundColor: "var(--tone-soft)",
          borderColor: "var(--tone-edge)",
          color: "var(--tone)",
        }}
      >
        {badge}
      </span>
    </>
  );

  const inlineStyle: CSSProperties = {
    ...TONE_VARS[tone],
    background: "linear-gradient(135deg, var(--tone-bg) 0%, var(--card) 86%)",
    borderColor: active ? "var(--tone-solid)" : "var(--tone-edge)",
  };

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        style={inlineStyle}
        className={sharedClass}
      >
        {body}
      </button>
    );
  }

  return (
    <div style={inlineStyle} className={sharedClass}>
      {body}
    </div>
  );
}

function ExpandableBranchCard({
  branch,
  gymId,
  expanded,
  onToggleExpand,
  canManageBranches,
  canViewFinancials,
  onEdit,
  onManage,
  onSwitch,
}: {
  branch: BranchItem;
  gymId: string;
  expanded: boolean;
  onToggleExpand: () => void;
  canManageBranches: boolean;
  canViewFinancials: boolean;
  onEdit: (branch: BranchItem) => void;
  onManage: (branch: BranchItem) => void;
  onSwitch: (branchId: string) => void;
}) {
  const detailsId = useId();
  const hasAttention =
    canViewFinancials && branch.pendingVerificationsCount > 0;
  const tone: SemanticTone = branch.isActive ? "green" : "red";
  const locationLabel = [branch.address, branch.city]
    .filter(Boolean)
    .join(", ");

  return (
    <article
      style={{
        ...TONE_VARS[tone],
        borderLeftColor: "var(--tone-solid)",
        background: expanded
          ? "linear-gradient(120deg, var(--tone-bg), transparent 90%), var(--card)"
          : undefined,
      }}
      className={`group/ocard min-w-0 rounded-[13px] border border-l-[3px] bg-card p-[13px] shadow-[var(--shadow-card)] transition-[border-color,background,box-shadow] duration-150 motion-reduce:transition-none hover:border-[var(--tone-edge)] hover:bg-[linear-gradient(120deg,var(--tone-bg),transparent_90%)] ${
        expanded ? "border-[var(--tone-edge)]" : "border-border"
      }`}
    >
      {/* Collapsed 2-Line Summary */}
      <button
        type="button"
        onClick={onToggleExpand}
        aria-expanded={expanded}
        aria-controls={detailsId}
        className="w-full text-left rounded-[9px] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-[38px] h-[38px] rounded-[11px] border inline-flex items-center justify-center shrink-0"
            style={{
              backgroundColor: "var(--tone-soft)",
              borderColor: "var(--tone-edge)",
              color: "var(--tone)",
            }}
            aria-hidden="true"
          >
            <Building2 className="w-[18px] h-[18px]" />
          </span>

          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-bold text-foreground leading-[1.35] [overflow-wrap:anywhere]">
              {branch.name}
            </span>
            <span className="block text-[12px] text-muted-foreground leading-[1.45] [overflow-wrap:anywhere] line-clamp-1">
              {locationLabel || "Address not added"}
            </span>
          </span>

          <span
            className="px-[7px] py-[4px] rounded-[8px] border text-[11.5px] font-semibold leading-none shrink-0"
            style={{
              backgroundColor: "var(--tone-bg)",
              borderColor: "var(--tone-edge)",
              color: "var(--tone)",
            }}
          >
            {branch.isActive ? "Active" : "Inactive"}
          </span>

          <ChevronDown
            className={`w-4 h-4 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none ${
              expanded ? "rotate-180" : ""
            }`}
            aria-hidden="true"
          />
        </div>

        <span className="block pl-[48px] mt-[7px] text-[12px] text-muted-foreground leading-[1.4] [overflow-wrap:anywhere]">
          {branch.isMain && (
            <>
              <strong className="font-semibold text-primary">Primary</strong>
              {" · "}
            </>
          )}
          <span className="tabular-nums">
            {branch.memberCount.toLocaleString("en-IN")}{" "}
            {branch.memberCount === 1 ? "member" : "members"}
          </span>
          {" · "}
          <span className="tabular-nums">
            {branch.staffCount.toLocaleString("en-IN")} staff
          </span>
        </span>
      </button>

      {/* Expanded Body — Only mounted when open */}
      {expanded && (
        <div
          id={detailsId}
          className="mt-2.5 pt-2.5 border-t border-divider space-y-2 text-[12px]"
        >
          <p className="text-muted-foreground leading-[1.5] [overflow-wrap:anywhere]">
            Manager ·{" "}
            <span className="font-medium text-foreground">
              {branch.managerName || "Unassigned"}
            </span>
          </p>

          {canViewFinancials && branch.monthlyCollections !== null && (
            <p className="text-muted-foreground leading-[1.5] tabular-nums">
              This month ·{" "}
              <span className="font-medium text-foreground">
                ₹{(branch.monthlyCollections ?? 0).toLocaleString("en-IN")}
              </span>
            </p>
          )}

          {hasAttention && (
            <Link
              href={`/app/${gymId}/payments?branchId=${branch.id}`}
              className="flex items-center gap-1.5 px-2.5 py-2 rounded-[9px] bg-warning-bg border border-warning-border text-warning-foreground text-[12px] font-semibold hover:opacity-90 transition-opacity"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {branch.pendingVerificationsCount} pending UPI verification
                {branch.pendingVerificationsCount === 1 ? "" : "s"}
              </span>
            </Link>
          )}

          <div className="flex items-center gap-1.5 pt-0.5">
            {canManageBranches && (
              <button
                type="button"
                disabled={!branch.isActive}
                onClick={() => onEdit(branch)}
                aria-label={`Edit ${branch.name}`}
                className="flex-1 min-w-0 min-h-[38px] px-2 rounded-[9px] border border-primary/30 bg-primary/10 hover:bg-primary/15 text-primary text-[12px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Edit2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Edit</span>
              </button>
            )}

            {branch.isActive && (
              <>
                <Link
                  href={`/app/${gymId}/staff`}
                  className="flex-1 min-w-0 min-h-[38px] px-2 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-foreground text-[12px] font-semibold inline-flex items-center justify-center gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Staff</span>
                </Link>

                <button
                  type="button"
                  onClick={() => onSwitch(branch.id)}
                  className="flex-1 min-w-0 min-h-[38px] px-2 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-foreground text-[12px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">View branch</span>
                </button>
              </>
            )}
          </div>

          {canManageBranches && !branch.isMain && (
            <button
              type="button"
              onClick={() => onManage(branch)}
              className={`w-full min-h-[38px] px-2.5 rounded-[9px] border text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                branch.isActive
                  ? "border-destructive-border bg-destructive-bg text-destructive-foreground hover:opacity-90"
                  : "border-success-border bg-success-bg text-success-foreground hover:opacity-90"
              }`}
            >
              {branch.isActive ? (
                <>
                  <Archive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Deactivate branch</span>
                </>
              ) : (
                <>
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>Reactivate branch</span>
                </>
              )}
            </button>
          )}
        </div>
      )}
    </article>
  );
}

export function BranchManagerClient({
  gymId,
  branches,
  currentBranchId,
  canManageBranches,
  canViewFinancials,
}: BranchManagerClientProps) {
  const router = useRouter();

  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<BranchFilter>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openBranchId, setOpenBranchId] = useState<string | null>(null);

  // Add / Edit / Manage Branch dialog state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchItem | null>(null);
  const [managingBranch, setManagingBranch] = useState<BranchItem | null>(null);
  const [manageLoading, setManageLoading] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);

  const activeBranches = useMemo(
    () => branches.filter((b) => b.isActive),
    [branches]
  );

  const archivedBranches = useMemo(
    () => branches.filter((b) => !b.isActive),
    [branches]
  );

  const branchesNeedingAttention = useMemo(
    () =>
      canViewFinancials
        ? branches.filter((b) => b.pendingVerificationsCount > 0)
        : [],
    [branches, canViewFinancials]
  );

  const effectiveFilterMode: BranchFilter =
    filterMode === "archived" && archivedBranches.length === 0
      ? "all"
      : filterMode === "attention" && branchesNeedingAttention.length === 0
        ? "all"
        : filterMode;

  const totalMembers = useMemo(
    () => activeBranches.reduce((sum, b) => sum + b.memberCount, 0),
    [activeBranches]
  );

  const totalActiveMembers = useMemo(
    () => activeBranches.reduce((sum, b) => sum + b.activeMemberCount, 0),
    [activeBranches]
  );

  const filteredBranches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return branches.filter((b) => {
      if (effectiveFilterMode === "active" && !b.isActive) return false;
      if (effectiveFilterMode === "archived" && b.isActive) return false;
      if (
        effectiveFilterMode === "attention" &&
        (!canViewFinancials || b.pendingVerificationsCount === 0)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        b.name.toLowerCase().includes(q) ||
        (b.city || "").toLowerCase().includes(q) ||
        (b.address || "").toLowerCase().includes(q) ||
        (b.managerName || "").toLowerCase().includes(q)
      );
    });
  }, [branches, search, effectiveFilterMode, canViewFinancials]);

  const showToolbar =
    branches.length >= 5 ||
    effectiveFilterMode !== "all" ||
    Boolean(search.trim());

  function handleSwitchBranch(branchId: string | null) {
    const cookieName = `gymapra_branch_${gymId}`;
    if (!branchId) {
      setPreferenceCookie(cookieName, "", 0);
      router.push(`/app/${gymId}/dashboard`);
    } else {
      setPreferenceCookie(cookieName, branchId, 31536000);
      router.push(`/app/${gymId}/dashboard?branchId=${branchId}`);
    }
    router.refresh();
  }

  function openEditModal(branch: BranchItem) {
    setEditingBranch(branch);
  }

  function openManageModal(branch: BranchItem) {
    setManageError(null);
    setManagingBranch(branch);
  }

  async function handleToggleArchive() {
    if (!managingBranch || !canManageBranches || manageLoading) return;
    if (managingBranch.isMain) {
      setManageError("The primary branch cannot be archived.");
      return;
    }

    const nextIsActive = !managingBranch.isActive;
    if (
      !nextIsActive &&
      (managingBranch.memberCount > 0 || managingBranch.staffCount > 0)
    ) {
      setManageError(
        "Reassign active members and staff assignments before archiving this branch."
      );
      return;
    }

    setManageLoading(true);
    setManageError(null);
    try {
      const res = await updateBranchAction({
        gymId,
        branchId: managingBranch.id,
        name: managingBranch.name,
        address: managingBranch.address ?? null,
        city: managingBranch.city ?? null,
        isActive: nextIsActive,
      });
      setManageLoading(false);
      if (!res.success) {
        setManageError(res.error || "Failed to update branch status.");
        return;
      }
      if (!nextIsActive && currentBranchId === managingBranch.id) {
        setPreferenceCookie("gymapra_branch_" + gymId, "", 0);
      }
      setManagingBranch(null);
      startTransition(() => router.refresh());
    } catch (err: unknown) {
      setManageLoading(false);
      setManageError(
        err instanceof Error ? err.message : "Failed to update branch status."
      );
    }
  }

  const manageArchiveBlocked = Boolean(
    managingBranch &&
      managingBranch.isActive &&
      (managingBranch.memberCount > 0 || managingBranch.staffCount > 0)
  );

  return (
    <div className="space-y-3.5 sm:space-y-4 text-foreground min-w-0">
      {/* 1. Header: Branches + All locations subtitle on left; Add branch right */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-foreground leading-tight truncate">
            Branches
          </h1>
          <p className="text-[12.5px] sm:text-[13px] text-muted-foreground mt-0.5 truncate">
            All locations
          </p>
        </div>

        {canManageBranches && (
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="min-h-[40px] sm:min-h-[42px] px-3.5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-[12.5px] sm:text-[13px] font-semibold inline-flex items-center gap-1.5 shadow-[var(--shadow-card)] cursor-pointer shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Add branch</span>
          </button>
        )}
      </div>

      {/* Read-only notice when user lacks branch management permissions */}
      {!canManageBranches && (
        <div
          role="status"
          className="px-3.5 py-2.5 rounded-[10px] border border-border bg-muted text-[12.5px] text-muted-foreground flex items-center gap-2"
        >
          <Lock className="w-4 h-4 shrink-0 text-foreground" aria-hidden="true" />
          <span>
            Read-only view. Creating or editing branches requires branch
            management permission.
          </span>
        </div>
      )}

      {/* 2. 3-Column Tinted KPI Cards (Multi-Branch) */}
      {branches.length > 1 && (
        <section
          aria-label="Branch summary"
          className="grid grid-cols-3 gap-2 sm:gap-2.5 lg:gap-3"
        >
          <BranchKpiTile
            tone="amber"
            label="Branches"
            value={branches.length}
            badge={
              archivedBranches.length > 0
                ? `${archivedBranches.length} inactive`
                : "All locations"
            }
            icon={Building2}
            active={effectiveFilterMode === "all"}
            onClick={() => setFilterMode("all")}
          />
          <BranchKpiTile
            tone="green"
            label="Active"
            value={activeBranches.length}
            badge="Locations"
            icon={CheckCircle2}
            active={effectiveFilterMode === "active"}
            onClick={() =>
              setFilterMode((prev) => (prev === "active" ? "all" : "active"))
            }
          />
          <BranchKpiTile
            tone="blue"
            label="Members"
            value={totalMembers}
            badge={`${totalActiveMembers} active`}
            icon={Users}
          />
        </section>
      )}

      {/* 3. Branch Directory Heading + Search & Status Filter Chips */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="text-[14.5px] sm:text-[15.5px] font-bold tracking-tight text-foreground">
            Branch directory
            <span className="font-medium text-muted-foreground tabular-nums">
              {" "}· {filteredBranches.length}
            </span>
          </h2>
          {search.trim() && (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="text-[12px] font-semibold text-primary hover:underline cursor-pointer"
            >
              Clear search
            </button>
          )}
        </div>

        {showToolbar && (
          <div className="space-y-2">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
              <div className="relative min-w-0">
                <Search
                  className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search branches"
                  aria-label="Search branches"
                  className="w-full h-[42px] pl-9 pr-9 bg-card border border-border-strong rounded-[10px] text-[13.5px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Clear search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-hover cursor-pointer"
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
                  effectiveFilterMode !== "all" || filtersOpen
                    ? "border-primary/50 bg-accent text-foreground"
                    : "border-border-strong bg-card hover:bg-hover text-foreground"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Filters</span>
                {effectiveFilterMode !== "all" && (
                  <span
                    className="w-2 h-2 rounded-full bg-primary shrink-0"
                    aria-label="Active status filter"
                  />
                )}
              </button>
            </div>

            {filtersOpen && (
              <div
                className="flex items-center gap-1.5 flex-wrap"
                role="group"
                aria-label="Branch status filter"
              >
                <button
                  type="button"
                  aria-pressed={effectiveFilterMode === "all"}
                  onClick={() => setFilterMode("all")}
                  className={`min-h-[32px] px-3 rounded-full border text-[12px] font-semibold transition-colors cursor-pointer ${
                    effectiveFilterMode === "all"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-text-secondary border-border hover:bg-hover hover:text-foreground"
                  }`}
                >
                  All ({branches.length})
                </button>
                <button
                  type="button"
                  aria-pressed={effectiveFilterMode === "active"}
                  onClick={() => setFilterMode("active")}
                  className={`min-h-[32px] px-3 rounded-full border text-[12px] font-semibold transition-colors cursor-pointer ${
                    effectiveFilterMode === "active"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-text-secondary border-border hover:bg-hover hover:text-foreground"
                  }`}
                >
                  Active ({activeBranches.length})
                </button>

                <button
                  type="button"
                  aria-pressed={effectiveFilterMode === "archived"}
                  onClick={() => setFilterMode("archived")}
                  className={`min-h-[32px] px-3 rounded-full border text-[12px] font-semibold transition-colors cursor-pointer ${
                    effectiveFilterMode === "archived"
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-card text-text-secondary border-border hover:bg-hover hover:text-foreground"
                  }`}
                >
                  Inactive ({archivedBranches.length})
                </button>

                {branchesNeedingAttention.length > 0 && canViewFinancials && (
                  <button
                    type="button"
                    aria-pressed={effectiveFilterMode === "attention"}
                    onClick={() => setFilterMode("attention")}
                    className={`min-h-[32px] px-3 rounded-full border text-[12px] font-semibold transition-colors cursor-pointer ${
                      effectiveFilterMode === "attention"
                        ? "bg-warning-bg text-warning-foreground border-warning"
                        : "bg-card text-warning-foreground border-warning-border hover:bg-warning-bg"
                    }`}
                  >
                    Attention ({branchesNeedingAttention.length})
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 4. Responsive Expandable Branch Cards Grid */}
      {filteredBranches.length === 0 ? (
        <div className="p-6 rounded-[14px] border border-border bg-card shadow-[var(--shadow-card)] text-center space-y-1.5">
          <Building2 className="w-7 h-7 text-muted-foreground mx-auto" aria-hidden="true" />
          <p className="text-[14px] font-semibold text-foreground">
            No matching branches
          </p>
          <p className="text-[12.5px] text-muted-foreground">
            {search
              ? "Try clearing your search term."
              : "Switch filters or add a branch to continue."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] gap-2.5 items-start">
          {filteredBranches.map((b) => (
            <ExpandableBranchCard
              key={b.id}
              branch={b}
              gymId={gymId}
              expanded={openBranchId === b.id}
              onToggleExpand={() =>
                setOpenBranchId((prev) => (prev === b.id ? null : b.id))
              }
              canManageBranches={canManageBranches}
              canViewFinancials={canViewFinancials}
              onEdit={openEditModal}
              onManage={openManageModal}
              onSwitch={handleSwitchBranch}
            />
          ))}
        </div>
      )}

      {/* Add Branch Dialog */}
      <BranchFormDialog
        key={modalOpen ? "create-open" : "create-closed"}
        gymId={gymId}
        mode="create"
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
      />

      {/* Edit Branch Dialog */}
      <BranchFormDialog
        key={editingBranch ? `edit-${editingBranch.id}` : "edit-closed"}
        gymId={gymId}
        mode="edit"
        isOpen={Boolean(editingBranch)}
        onClose={() => setEditingBranch(null)}
        initialBranch={
          editingBranch
            ? {
                id: editingBranch.id,
                name: editingBranch.name,
                address: editingBranch.address,
                city: editingBranch.city,
                isActive: editingBranch.isActive,
                isMain: editingBranch.isMain,
              }
            : null
        }
      />

      {/* Archive / Restore Branch Dialog */}
      <ResponsiveMemberDialog
        isOpen={Boolean(managingBranch)}
        onRequestClose={() => {
          if (!manageLoading) {
            setManagingBranch(null);
            setManageError(null);
          }
        }}
        title={managingBranch?.isActive ? "Deactivate branch" : "Reactivate branch"}
        subtitle={managingBranch?.name ?? ""}
        icon={
          managingBranch?.isActive ? (
            <Archive className="w-5 h-5" />
          ) : (
            <RotateCcw className="w-5 h-5" />
          )
        }
        maxWidthClass="md:max-w-[460px]"
        footer={
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2">
            <button
              type="button"
              disabled={manageLoading}
              onClick={() => {
                setManagingBranch(null);
                setManageError(null);
              }}
              className="h-11 px-4 rounded-xl border border-border bg-card hover:bg-muted text-sm font-semibold text-foreground cursor-pointer disabled:opacity-50"
            >
              {manageArchiveBlocked ? "Close" : "Cancel"}
            </button>

            {!manageArchiveBlocked && managingBranch && (
              <button
                type="button"
                disabled={manageLoading}
                onClick={handleToggleArchive}
                className={`h-11 px-4 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 ${
                  managingBranch.isActive
                    ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    : "bg-primary text-primary-foreground hover:bg-primary/90"
                }`}
              >
                {manageLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : managingBranch.isActive ? (
                  <Archive className="w-4 h-4" />
                ) : (
                  <RotateCcw className="w-4 h-4" />
                )}
                <span>
                  {managingBranch.isActive
                    ? "Deactivate branch"
                    : "Reactivate branch"}
                </span>
              </button>
            )}
          </div>
        }
      >
        {managingBranch && (
          <div className="space-y-3 text-sm text-foreground">
            {manageError && (
              <div
                role="alert"
                className="p-3 rounded-lg border border-destructive-border bg-destructive-bg text-destructive-foreground text-xs font-medium"
              >
                {manageError}
              </div>
            )}

            {manageArchiveBlocked ? (
              <div className="p-3 rounded-lg border border-info-border bg-info-bg text-info-foreground text-xs leading-relaxed">
                This branch currently has{" "}
                <strong>{managingBranch.memberCount}</strong> member record
                {managingBranch.memberCount === 1 ? "" : "s"} and{" "}
                <strong>{managingBranch.staffCount}</strong> staff assignment
                {managingBranch.staffCount === 1 ? "" : "s"}. Reassign them
                before deactivating.
              </div>
            ) : managingBranch.isActive ? (
              <p className="text-sm font-normal text-muted-foreground leading-relaxed">
                Deactivate <strong>{managingBranch.name}</strong> to hide it from
                active branch operations. Existing historical records remain
                preserved.
              </p>
            ) : (
              <p className="text-sm font-normal text-muted-foreground leading-relaxed">
                Reactivate <strong>{managingBranch.name}</strong> to make it active
                and selectable across your gym workspace again.
              </p>
            )}
          </div>
        )}
      </ResponsiveMemberDialog>
    </div>
  );
}
