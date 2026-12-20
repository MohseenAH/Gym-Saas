"use client";

import { setPreferenceCookie } from "@/lib/preference-cookie";
import { useState, useMemo, startTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  Plus,
  MapPin,
  Users,
  Search,
  AlertTriangle,
  MoreHorizontal,
  Edit2,
  ArrowLeftRight,
  ExternalLink,
  ListFilter,
  ShieldCheck,
  UserCheck,
  IndianRupee,
  Archive,
  RotateCcw,
  Loader2,
  Lock,
} from "lucide-react";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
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

type BranchFilter = "active" | "archived" | "attention";

export function BranchManagerClient({
  gymId,
  branches,
  currentBranchId,
  canManageBranches,
  canViewFinancials,
}: BranchManagerClientProps) {
  const router = useRouter();

  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<BranchFilter>("active");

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
      ? "active"
      : filterMode === "attention" && branchesNeedingAttention.length === 0
        ? "active"
        : filterMode;

  const isSingleBranchWorkspace =
    activeBranches.length === 1 && archivedBranches.length === 0;

  // Aggregated metrics over active branches (financials strictly gated)
  const totalMembers = useMemo(
    () => activeBranches.reduce((sum, b) => sum + b.memberCount, 0),
    [activeBranches]
  );

  const totalActiveMembers = useMemo(
    () => activeBranches.reduce((sum, b) => sum + b.activeMemberCount, 0),
    [activeBranches]
  );

  const totalStaff = useMemo(
    () => activeBranches.reduce((sum, b) => sum + b.staffCount, 0),
    [activeBranches]
  );

  const totalCollections = useMemo(
    () =>
      canViewFinancials
        ? activeBranches.reduce(
            (sum, b) => sum + (b.monthlyCollections ?? 0),
            0
          )
        : 0,
    [activeBranches, canViewFinancials]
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
        (b.address || "").toLowerCase().includes(q)
      );
    });
  }, [branches, search, effectiveFilterMode, canViewFinancials]);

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
    <div className="space-y-4 sm:space-y-5 text-foreground min-w-0">
      {/* Page Header */}
      <div className="flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-[var(--radius)] bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
            Branch Management
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {branches.length > 1 && (
            <button
              type="button"
              onClick={() => handleSwitchBranch(null)}
              className="min-h-10 px-3 rounded-[var(--radius)] border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ListFilter className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">View All Branches</span>
              <span className="sm:hidden">View All</span>
            </button>
          )}

          {canManageBranches && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="min-h-10 px-3.5 rounded-[var(--radius)] bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Add branch</span>
            </button>
          )}
        </div>
      </div>

      {/* Read-only notice when user lacks branch management permissions */}
      {!canManageBranches && (
        <div
          role="status"
          className="px-3.5 py-2.5 rounded-[var(--radius)] border border-border bg-muted text-xs text-muted-foreground flex items-center gap-2"
        >
          <Lock className="w-4 h-4 shrink-0 text-foreground" />
          <span>
            Read-only view. Creating or editing branches requires branch
            management permission.
          </span>
        </div>
      )}

      {/* Multi-branch Summary KPIs (Compact B-Inline Mobile / Stacked Desktop) */}
      {!isSingleBranchWorkspace && (
        <KpiGrid
          columns={canViewFinancials ? "4" : "auto"}
          className={
            canViewFinancials ? "" : "sm:grid-cols-3 lg:grid-cols-3"
          }
          aria-label="Branch summary"
        >
          <KpiCard
            solid
            density="responsive"
            label="Active branches"
            value={activeBranches.length}
            subtext={
              archivedBranches.length > 0
                ? `${archivedBranches.length} archived`
                : undefined
            }
            variant="purple"
            icon={<Building2 className="w-4 h-4" />}
          />
          <KpiCard
            solid
            density="responsive"
            label="Total members"
            value={totalMembers}
            subtext={`${totalActiveMembers} active`}
            variant="green"
            icon={<Users className="w-4 h-4" />}
          />
          <KpiCard
            solid
            density="responsive"
            label="Staff assignments"
            value={totalStaff}
            variant="blue"
            icon={<ShieldCheck className="w-4 h-4" />}
          />
          {canViewFinancials && (
            <KpiCard
              solid
              density="responsive"
              label="This month"
              value={`₹${totalCollections.toLocaleString("en-IN")}`}
              subtext="Across active branches"
              variant="amber"
              icon={<IndianRupee className="w-4 h-4" />}
            />
          )}
        </KpiGrid>
      )}

      {/* Section Title + Active / Archived / Attention Filters + Optional Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="text-base font-bold tracking-tight text-foreground">
            {isSingleBranchWorkspace ? "Your branch" : "Branches"}
          </h2>

          {(archivedBranches.length > 0 ||
            branchesNeedingAttention.length > 0) && (
            <div
              className="flex items-center gap-1.5 flex-wrap"
              role="group"
              aria-label="Branch status filter"
            >
              <button
                type="button"
                aria-pressed={effectiveFilterMode === "active"}
                onClick={() => setFilterMode("active")}
                className={`min-h-9 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                  effectiveFilterMode === "active"
                    ? "bg-accent text-accent-foreground border-border"
                    : "bg-card text-muted-foreground border-border hover:bg-muted hover:text-foreground"
                }`}
              >
                Active ({activeBranches.length})
              </button>

              {archivedBranches.length > 0 && (
                <button
                  type="button"
                  aria-pressed={effectiveFilterMode === "archived"}
                  onClick={() => setFilterMode("archived")}
                  className={`min-h-9 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    effectiveFilterMode === "archived"
                      ? "bg-accent text-accent-foreground border-border"
                      : "bg-card text-muted-foreground border-border hover:bg-muted hover:text-foreground"
                  }`}
                >
                  Archived ({archivedBranches.length})
                </button>
              )}

              {branchesNeedingAttention.length > 0 && canViewFinancials && (
                <button
                  type="button"
                  aria-pressed={effectiveFilterMode === "attention"}
                  onClick={() => setFilterMode("attention")}
                  className={`min-h-9 px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                    effectiveFilterMode === "attention"
                      ? "bg-destructive/15 text-destructive border-destructive/30"
                      : "bg-card text-destructive border-border hover:bg-muted"
                  }`}
                >
                  Attention ({branchesNeedingAttention.length})
                </button>
              )}
            </div>
          )}

          {archivedBranches.length === 0 &&
            branchesNeedingAttention.length === 0 &&
            !isSingleBranchWorkspace && (
              <span className="text-xs text-muted-foreground">
                {activeBranches.length}{" "}
                {activeBranches.length === 1 ? "branch" : "branches"}
              </span>
            )}
        </div>

        {branches.length > 2 && (
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, city, address..."
              aria-label="Search branches"
              className="w-full h-10 pl-9 pr-3 bg-card border border-border rounded-[var(--radius)] text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:ring-2 focus:ring-ring"
            />
          </div>
        )}
      </div>

      {/* Branches Grid */}
      {filteredBranches.length === 0 ? (
        <div className="p-8 rounded-[var(--radius)] border border-dashed border-border bg-card text-center space-y-2">
          <Building2 className="w-8 h-8 text-muted-foreground mx-auto" />
          <p className="text-sm font-semibold text-foreground">
            No branches in this view
          </p>
          <p className="text-xs text-muted-foreground">
            {search
              ? "Try clearing your search term."
              : "Switch filters or add a branch to continue."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 items-start">
          {filteredBranches.map((b) => {
            const isCurrentContext = currentBranchId === b.id;
            const hasAttention =
              canViewFinancials && b.pendingVerificationsCount > 0;
            const locationLabel = [b.address, b.city]
              .filter(Boolean)
              .join(", ");

            return (
              <article
                key={b.id}
                className={`rounded-[var(--radius)] bg-card border shadow-xs p-3.5 sm:p-4 flex flex-col gap-3 min-w-0 ${
                  !b.isActive
                    ? "border-dashed border-border opacity-90"
                    : isCurrentContext
                      ? "border-primary/50"
                      : "border-border"
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-2.5 min-w-0">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-foreground leading-snug wrap-anywhere">
                        {b.name}
                      </h3>
                      <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                        {b.isMain && (
                          <span className="text-[11px] font-medium text-muted-foreground">
                            Primary branch
                          </span>
                        )}
                        {isCurrentContext && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-accent text-accent-foreground border border-border">
                            Current
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold border shrink-0 ${
                      b.isActive
                        ? "bg-[var(--success-bg)] text-[var(--success-foreground)] border-[var(--success-border)]"
                        : "bg-muted text-muted-foreground border-border"
                    }`}
                  >
                    {b.isActive ? "Active" : "Archived"}
                  </span>
                </div>

                {/* Address / Manager */}
                <div className="space-y-1 text-xs text-muted-foreground min-w-0">
                  <div className="flex items-start gap-1.5 min-w-0">
                    <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span className="wrap-anywhere">
                      {locationLabel || "Address not added"}
                    </span>
                  </div>
                  {b.managerName && (
                    <div className="flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">Manager: {b.managerName}</span>
                    </div>
                  )}
                </div>

                {/* Attention Alert (Financial role gated) */}
                {hasAttention && (
                  <Link
                    href={`/app/${gymId}/payments?branchId=${b.id}`}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[var(--warning-bg)] border border-[var(--warning-border)] text-[var(--warning-foreground)] text-xs font-semibold hover:opacity-90 transition-opacity"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {b.pendingVerificationsCount} pending UPI verification
                      {b.pendingVerificationsCount === 1 ? "" : "s"}
                    </span>
                  </Link>
                )}

                {/* Compact Branch Stats */}
                <div
                  className={`grid gap-2 ${
                    canViewFinancials ? "grid-cols-3" : "grid-cols-2"
                  }`}
                >
                  <div className="p-2.5 rounded-lg bg-muted border border-border min-w-0">
                    <div className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                      <Users className="w-3 h-3 shrink-0" />
                      <span className="truncate">Members</span>
                    </div>
                    <div className="text-base font-bold text-foreground mt-0.5 tabular-nums">
                      {b.memberCount.toLocaleString("en-IN")}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {b.activeMemberCount} active
                    </div>
                  </div>

                  <div className="p-2.5 rounded-lg bg-muted border border-border min-w-0">
                    <div className="text-[11px] font-medium text-muted-foreground flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 shrink-0" />
                      <span className="truncate">Staff</span>
                    </div>
                    <div className="text-base font-bold text-foreground mt-0.5 tabular-nums">
                      {b.staffCount.toLocaleString("en-IN")}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      assigned
                    </div>
                  </div>

                  {canViewFinancials && (
                    <div className="p-2.5 rounded-lg bg-muted border border-border min-w-0">
                      <div className="text-[11px] font-medium text-muted-foreground truncate">
                        This month
                      </div>
                      <div className="text-sm sm:text-base font-bold text-foreground mt-0.5 tabular-nums wrap-anywhere">
                        ₹{(b.monthlyCollections ?? 0).toLocaleString("en-IN")}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        collected
                      </div>
                    </div>
                  )}
                </div>

                {/* Actions Footer */}
                <div className="pt-2.5 border-t border-divider flex items-center gap-2 flex-wrap">
                  <Link
                    href={`/app/${gymId}/members?branchId=${b.id}`}
                    className="flex-1 min-w-0 min-h-10 px-2.5 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">View members</span>
                  </Link>

                  <button
                    type="button"
                    onClick={() => handleSwitchBranch(b.id)}
                    className={`min-h-10 px-3 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      isCurrentContext
                        ? "bg-primary text-primary-foreground hover:bg-primary/90"
                        : "border border-border bg-card hover:bg-muted text-foreground"
                    }`}
                  >
                    {isCurrentContext ? (
                      <>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span>Open</span>
                      </>
                    ) : (
                      <>
                        <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                        <span>Switch</span>
                      </>
                    )}
                  </button>

                  {canManageBranches && (
                    <button
                      type="button"
                      disabled={!b.isActive}
                      onClick={() => openEditModal(b)}
                      aria-label={`Edit ${b.name}`}
                      className="min-h-10 px-3 rounded-lg border border-border bg-card hover:bg-muted text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Edit</span>
                    </button>
                  )}

                  {canManageBranches && !b.isMain && (
                    <button
                      type="button"
                      onClick={() => openManageModal(b)}
                      aria-label={`Manage ${b.name}`}
                      className="h-10 w-10 rounded-lg border border-border bg-card hover:bg-muted text-foreground inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Single-branch subtle guidance */}
      {isSingleBranchWorkspace && (
        <div className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
            <Plus className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">
              Opening another location?
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              Add a branch when you need to manage a second gym location.
            </p>
          </div>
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
        title="Manage branch"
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
                    ? "Archive branch"
                    : "Restore branch"}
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
                className="p-3 rounded-lg border border-[var(--destructive-border)] bg-[var(--destructive-bg)] text-[var(--destructive-foreground)] text-xs font-medium"
              >
                {manageError}
              </div>
            )}

            {manageArchiveBlocked ? (
              <div className="p-3 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)] text-[var(--info-foreground)] text-xs leading-relaxed">
                This branch currently has{" "}
                <strong>{managingBranch.memberCount}</strong> member record
                {managingBranch.memberCount === 1 ? "" : "s"} and{" "}
                <strong>{managingBranch.staffCount}</strong> staff assignment
                {managingBranch.staffCount === 1 ? "" : "s"}. Reassign them
                before archiving.
              </div>
            ) : managingBranch.isActive ? (
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Archive <strong>{managingBranch.name}</strong> to hide it from
                active branch operations. Existing historical records remain
                preserved.
              </p>
            ) : (
              <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
                Restore <strong>{managingBranch.name}</strong> to make it active
                and selectable across your gym workspace again.
              </p>
            )}
          </div>
        )}
      </ResponsiveMemberDialog>
    </div>
  );
}
