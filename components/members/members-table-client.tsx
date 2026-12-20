"use client";

import { useState, useMemo, useRef } from "react";
import {
  Search,
  Clock,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Users,
  CheckCircle2,
  SlidersHorizontal,
  Layers,
  Sparkles,
  X,
} from "lucide-react";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import {
  ExpandableMemberCard,
  MemberCardGrid,
  type ExpandableMemberFact,
} from "@/components/ui/expandable-member-card";
import { QuickEnrollModal } from "@/components/members/quick-enroll-modal";
import { BulkImportModal } from "@/components/members/bulk-import-modal";

export interface MemberListItem {
  id: string;
  fullName: string;
  phone: string;
  email?: string | null;
  avatarUrl?: string | null;
  status: "active" | "inactive" | "suspended";
  notes?: string | null;
  createdAt: string;
  userId?: string | null;
  branchId?: string;
  branchName: string;
  joiningDate?: string | null;
  activePlan?: {
    name: string;
    startDate?: string;
    endDate: string;
    daysLeft: number;
    isExpired: boolean;
    isExpiringSoon: boolean;
    isUpcoming?: boolean;
    isTrial?: boolean;
  } | null;
  outstandingDues?: number | null;
  isBalanceKnown?: boolean;
  lastVisit?: string | null;
  hasPendingInvite: boolean;
}

interface MembersTableClientProps {
  gymId: string;
  branchId?: string;
  members: MemberListItem[];
  branches: { id: string; name: string }[];
  quickImportBranches?: { id: string; name: string }[];
  plans?: Array<{
    id: string;
    name: string;
    price: number;
    durationDays: number;
    branchId?: string | null;
  }>;
  permissions?: {
    canManageMembers?: boolean;
    canQuickImport?: boolean;
    canViewFinancials?: boolean;
  };
}

type FilterType = "all" | "active" | "expiring" | "expired" | "trial" | "unassigned";
type SortType = "default" | "name" | "due";

const FILTER_TITLES: Record<FilterType, string> = {
  all: "All members",
  active: "Active members",
  expiring: "Expiring soon",
  expired: "Expired",
  trial: "Trial",
  unassigned: "Unassigned",
};

function normalizeDigits(val: string): string {
  return val.replace(/\D/g, "");
}

function formatEndDateLabel(dateStr: string): string {
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? new Date(`${dateStr}T00:00:00Z`)
    : new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function getMemberCardPresentation(m: MemberListItem): {
  status: React.ComponentProps<typeof ExpandableMemberCard>["status"];
  expiryLabel?: string;
  expiryValue?: string;
  expiryTone: "default" | "warning" | "danger" | "success";
  pendingBalance?: number;
} {
  if (!m.activePlan) {
    return {
      status: "unassigned",
      expiryTone: "default",
      pendingBalance: undefined,
    };
  }

  const formattedEnd = formatEndDateLabel(m.activePlan.endDate);
  const pendingBalance =
    m.isBalanceKnown !== false && typeof m.outstandingDues === "number"
      ? m.outstandingDues
      : undefined;

  if (m.activePlan.isExpired) {
    return {
      status: "expired",
      expiryLabel: "Expired on",
      expiryValue: formattedEnd,
      expiryTone: "danger",
      pendingBalance,
    };
  }

  if (m.activePlan.isUpcoming) {
    return {
      status: "upcoming",
      expiryLabel: "Starts on",
      expiryValue: m.activePlan.startDate
        ? formatEndDateLabel(m.activePlan.startDate)
        : formattedEnd,
      expiryTone: "default",
      pendingBalance,
    };
  }

  if (m.activePlan.isTrial) {
    return {
      status: "trial",
      expiryLabel: "Trial ends",
      expiryValue: m.activePlan.daysLeft === 0 ? "Today" : formattedEnd,
      expiryTone: "default",
      pendingBalance,
    };
  }

  if (m.activePlan.isExpiringSoon) {
    return {
      status: "expiring",
      expiryLabel: "Expires",
      expiryValue: m.activePlan.daysLeft === 0 ? "Today" : formattedEnd,
      expiryTone: "warning",
      pendingBalance,
    };
  }

  return {
    status: "active",
    expiryLabel: "Expires",
    expiryValue: formattedEnd,
    expiryTone: "default",
    pendingBalance,
  };
}

export function MembersTableClient({
  gymId,
  branchId = "",
  members,
  branches,
  quickImportBranches,
  plans = [],
  permissions,
}: MembersTableClientProps) {
  const canManageMembers = permissions?.canManageMembers ?? true;
  const canQuickImport = permissions?.canQuickImport ?? canManageMembers;
  const canViewFinancials = permissions?.canViewFinancials ?? true;

  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState<FilterType>("all");
  const [selectedBranch, setSelectedBranch] = useState<string>("all");
  const [selectedPlan, setSelectedPlan] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortType>("default");
  const [showFilters, setShowFilters] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);
  const resultsHeadingRef = useRef<HTMLDivElement>(null);

  const planFilterOptions = useMemo(() => {
    const names = new Set<string>();
    plans.forEach((p) => {
      if (p.name?.trim()) names.add(p.name.trim());
    });
    members.forEach((m) => {
      if (m.activePlan?.name?.trim()) names.add(m.activePlan.name.trim());
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [plans, members]);

  // Calculate 6 interactive summary stats across complete authorized member/branch scope
  const stats = useMemo(() => {
    let active = 0;
    let expiring = 0;
    let expired = 0;
    let trial = 0;
    let unassigned = 0;

    members.forEach((m) => {
      if (!m.activePlan) {
        unassigned++;
      } else if (m.activePlan.isExpired) {
        expired++;
      } else if (!m.activePlan.isUpcoming) {
        active++;
        if (m.activePlan.isExpiringSoon) expiring++;
        if (m.activePlan.isTrial) trial++;
      }
    });

    return {
      total: members.length,
      active,
      expiring,
      expired,
      trial,
      unassigned,
    };
  }, [members]);

  const activeFilterType: FilterType =
    (filterType === "trial" && stats.trial === 0) ||
    (filterType === "unassigned" && stats.unassigned === 0)
      ? "all"
      : filterType;

  // Filtered and sorted roster
  const filteredMembers = useMemo(() => {
    const queryLower = search.trim().toLowerCase();
    const queryDigits = normalizeDigits(queryLower);

    const list = members.filter((m) => {
      if (selectedBranch !== "all" && m.branchName !== selectedBranch) {
        return false;
      }

      if (selectedPlan === "__unassigned__") {
        if (m.activePlan) return false;
      } else if (selectedPlan !== "all") {
        if (m.activePlan?.name !== selectedPlan) return false;
      }

      if (activeFilterType === "active") {
        if (!m.activePlan || m.activePlan.isExpired || m.activePlan.isUpcoming) return false;
      } else if (activeFilterType === "expiring") {
        if (!m.activePlan || m.activePlan.isExpired || m.activePlan.isUpcoming || !m.activePlan.isExpiringSoon) {
          return false;
        }
      } else if (activeFilterType === "expired") {
        if (!m.activePlan || !m.activePlan.isExpired) return false;
      } else if (activeFilterType === "trial") {
        if (!m.activePlan || m.activePlan.isExpired || m.activePlan.isUpcoming || !m.activePlan.isTrial) {
          return false;
        }
      } else if (activeFilterType === "unassigned") {
        if (m.activePlan) return false;
      }

      if (!queryLower) return true;
      const matchesName = m.fullName.toLowerCase().includes(queryLower);
      const matchesPhone =
        queryDigits.length > 0 && normalizeDigits(m.phone).includes(queryDigits);
      return matchesName || matchesPhone;
    });

    if (sortBy === "name") {
      return [...list].sort((a, b) => a.fullName.localeCompare(b.fullName));
    }
    if (sortBy === "due" && canViewFinancials) {
      return [...list].sort(
        (a, b) => (b.outstandingDues ?? 0) - (a.outstandingDues ?? 0)
      );
    }
    return list;
  }, [
    members,
    search,
    activeFilterType,
    selectedBranch,
    selectedPlan,
    sortBy,
    canViewFinancials,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedMembers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredMembers.slice(start, start + pageSize);
  }, [filteredMembers, safePage, pageSize]);

  const startIndex = filteredMembers.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endIndex = Math.min(safePage * pageSize, filteredMembers.length);

  const hasActiveFilters =
    activeFilterType !== "all" ||
    selectedBranch !== "all" ||
    selectedPlan !== "all" ||
    sortBy !== "default" ||
    Boolean(search.trim());

  function handleFilterSelect(next: FilterType) {
    setFilterType((prev) => (prev === next && next !== "all" ? "all" : next));
    setExpandedMemberId(null);
    setCurrentPage(1);
    const el = resultsHeadingRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      const reduced =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "nearest",
      });
    }
  }

  function resetAllFilters() {
    setSearch("");
    setFilterType("all");
    setSelectedBranch("all");
    setSelectedPlan("all");
    setSortBy("default");
    setExpandedMemberId(null);
    setCurrentPage(1);
  }

  const effectiveBranchId = branchId || branches[0]?.id || "";
  const isMultiBranch = branches.length > 1;
  const resolvedQuickImportBranches = quickImportBranches ?? branches;
  const quickImportInitialBranchId =
    resolvedQuickImportBranches.length === 1
      ? resolvedQuickImportBranches[0]?.id || ""
      : branchId;

  return (
    <div className="space-y-3.5 sm:space-y-4 text-foreground">
      {/* 0. Members V4 Page Header: Heading left + separate Add Member & Bulk Import right */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-foreground min-w-0 truncate">
          Members
        </h1>

        {(canManageMembers || canQuickImport) && (
          <div className="flex items-center gap-2 shrink-0">
            {canManageMembers && (
              <QuickEnrollModal
                gymId={gymId}
                branchId={effectiveBranchId}
                branches={branches}
                plans={plans}
                compactIconOnMobile
                triggerLabel="Add member"
                triggerAriaLabel="Add member"
                triggerClassName="min-h-[44px] min-w-[44px] w-11 md:w-auto px-0 md:px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground border border-primary text-xs sm:text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            )}
            {canQuickImport && (
              <BulkImportModal
                gymId={gymId}
                branchId={quickImportInitialBranchId}
                branches={resolvedQuickImportBranches}
                plans={plans.map((p) => ({ ...p, isActive: true }))}
                compactIconOnMobile
                triggerLabel="Bulk import"
                triggerAriaLabel="Bulk import members"
                triggerClassName="min-h-[44px] min-w-[44px] w-11 md:w-auto px-0 md:px-3.5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-card hover:bg-hover text-foreground border border-border-strong text-xs sm:text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            )}
          </div>
        )}
      </div>

      {/* 1. Responsive KPI Grid: Mobile B-Inline, Desktop Compact Stacked */}
      <KpiGrid ariaLabel="Member summary">
        <KpiCard
          solid
          density="responsive"
          label="Total members"
          value={stats.total.toLocaleString("en-IN")}
          variant="slate"
          icon={<Users />}
          active={activeFilterType === "all"}
          onClick={() => handleFilterSelect("all")}
        />
        <KpiCard
          solid
          density="responsive"
          label="Active members"
          value={stats.active.toLocaleString("en-IN")}
          variant="green"
          icon={<CheckCircle2 />}
          active={activeFilterType === "active"}
          onClick={() => handleFilterSelect("active")}
        />
        <KpiCard
          solid
          density="responsive"
          label="Expiring soon"
          value={stats.expiring.toLocaleString("en-IN")}
          variant="amber"
          icon={<Clock />}
          active={activeFilterType === "expiring"}
          onClick={() => handleFilterSelect("expiring")}
        />
        <KpiCard
          solid
          density="responsive"
          label="Expired"
          value={stats.expired.toLocaleString("en-IN")}
          variant="red"
          icon={<AlertCircle />}
          active={activeFilterType === "expired"}
          onClick={() => handleFilterSelect("expired")}
        />
        {stats.trial > 0 && (
          <KpiCard
            solid
            density="responsive"
            label="Trial"
            value={stats.trial.toLocaleString("en-IN")}
            variant="blue"
            icon={<Sparkles />}
            active={activeFilterType === "trial"}
            onClick={() => handleFilterSelect("trial")}
          />
        )}
        {stats.unassigned > 0 && (
          <KpiCard
            solid
            density="responsive"
            label="Unassigned"
            value={stats.unassigned.toLocaleString("en-IN")}
            variant="slate"
            icon={<Layers />}
            active={activeFilterType === "unassigned"}
            onClick={() => handleFilterSelect("unassigned")}
          />
        )}
      </KpiGrid>

      {/* 2. Search Input + Compact Filter Button on Same Row */}
      <div className="space-y-2.5">
        <div className="flex flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search
              className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search by name or phone"
              aria-label="Search members"
              className="w-full h-11 pl-9 pr-9 rounded-lg bg-input-bg border border-border-strong text-[13px] sm:text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-ring transition-colors"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setCurrentPage(1);
                }}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-hover cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            aria-controls="members-filter-panel"
            aria-label="Filters"
            title="Filters"
            className={`h-11 w-11 inline-flex items-center justify-center rounded-lg border transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              showFilters ||
              selectedBranch !== "all" ||
              selectedPlan !== "all" ||
              sortBy !== "default" ||
              activeFilterType !== "all"
                ? "bg-accent text-accent-foreground border-primary"
                : "bg-card text-foreground hover:bg-hover border-border-strong"
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Expandable Filter Panel */}
        {showFilters && (
          <div
            id="members-filter-panel"
            className="p-3 rounded-[10px] bg-card border border-border flex flex-wrap items-center justify-between gap-2.5 shadow-[var(--shadow-card)]"
          >
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                <span>Plan</span>
                <select
                  value={selectedPlan}
                  onChange={(e) => {
                    setSelectedPlan(e.target.value);
                    setCurrentPage(1);
                  }}
                  aria-label="Filter by plan"
                  className="h-9 px-2.5 rounded-md bg-input-bg border border-border-strong text-xs font-medium text-foreground max-w-[160px]"
                >
                  <option value="all">All plans</option>
                  {planFilterOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                  {stats.unassigned > 0 && (
                    <option value="__unassigned__">No plan assigned</option>
                  )}
                </select>
              </label>

              {isMultiBranch && (
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                  <span>Branch</span>
                  <select
                    value={selectedBranch}
                    onChange={(e) => {
                      setSelectedBranch(e.target.value);
                      setCurrentPage(1);
                    }}
                    aria-label="Filter by branch"
                    className="h-9 px-2.5 rounded-md bg-input-bg border border-border-strong text-xs font-medium text-foreground max-w-[150px]"
                  >
                    <option value="all">All branches</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary">
                <span>Sort</span>
                <select
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as SortType);
                    setCurrentPage(1);
                  }}
                  aria-label="Sort members"
                  className="h-9 px-2.5 rounded-md bg-input-bg border border-border-strong text-xs font-medium text-foreground"
                >
                  <option value="default">Default</option>
                  <option value="name">Name A–Z</option>
                  {canViewFinancials && <option value="due">Highest dues</option>}
                </select>
              </label>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        )}
      </div>

      {/* Results Header */}
      <div
        id="members-results-heading"
        ref={resultsHeadingRef}
        className="flex items-center justify-between gap-2 min-h-[28px]"
      >
        <strong className="text-[14px] sm:text-[15px] font-bold text-foreground">
          {FILTER_TITLES[activeFilterType]} · {filteredMembers.length}
        </strong>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetAllFilters}
            className="text-xs font-semibold text-primary hover:underline cursor-pointer px-1 py-1"
          >
            Reset filters
          </button>
        )}
      </div>

      {/* 3. Empty State */}
      {filteredMembers.length === 0 ? (
        <div className="bg-card border border-dashed border-border-strong rounded-[10px] p-8 sm:p-10 text-center">
          <div className="w-11 h-11 rounded-xl bg-accent text-accent-foreground flex items-center justify-center mx-auto mb-3">
            <Users className="w-5 h-5" aria-hidden="true" />
          </div>
          <h3 className="text-base font-bold text-foreground">
            {members.length === 0 ? "No members yet" : "No matching members"}
          </h3>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1 max-w-sm mx-auto">
            {members.length === 0
              ? "Add your first member or import existing records."
              : "Try adjusting your search query or clearing active filters."}
          </p>
          {members.length > 0 && hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="mt-4 min-h-[40px] px-4 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary-hover transition-colors cursor-pointer"
            >
              Reset filters
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 4. Universal Expandable Member Cards Grid */}
          <MemberCardGrid ariaLabel="Member directory">
            {paginatedMembers.map((m) => {
              const cardProps = getMemberCardPresentation(m);
              const isExpanded = expandedMemberId === m.id;
              const extraFacts: ExpandableMemberFact[] = [];
              if (m.joiningDate) {
                extraFacts.push({
                  label: "Joined",
                  value: formatEndDateLabel(m.joiningDate),
                  tone: "default",
                });
              }
              if (canViewFinancials && m.isBalanceKnown === false && m.activePlan) {
                extraFacts.push({
                  label: "Pending fees",
                  value: "Not recorded",
                  tone: "default",
                });
              }
              return (
                <ExpandableMemberCard
                  key={m.id}
                  fullName={m.fullName}
                  avatarUrl={m.avatarUrl}
                  status={cardProps.status}
                  planName={m.activePlan?.name ?? null}
                  branchName={m.branchName}
                  showBranch={isMultiBranch}
                  phone={m.phone}
                  expiryLabel={cardProps.expiryLabel}
                  expiryValue={cardProps.expiryValue}
                  expiryTone={cardProps.expiryTone}
                  lastVisit={m.lastVisit}
                  pendingBalance={cardProps.pendingBalance}
                  showFinancials={canViewFinancials}
                  extraFacts={extraFacts.length > 0 ? extraFacts : undefined}
                  profileHref={`/app/${gymId}/members/${m.id}`}
                  expanded={isExpanded}
                  onToggleExpand={(next) =>
                    setExpandedMemberId(next ? m.id : null)
                  }
                />
              );
            })}
          </MemberCardGrid>

          {/* 5. Pagination Footer */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 text-xs text-muted-foreground">
            <div>
              Showing <span className="font-bold text-foreground">{startIndex}–{endIndex}</span> of{" "}
              <span className="font-bold text-foreground">{filteredMembers.length}</span> members
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                  className="h-8 w-8 rounded-lg border border-border bg-card flex items-center justify-center text-foreground disabled:opacity-40 hover:bg-muted cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2.5 font-semibold text-foreground tabular-nums">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                  className="h-8 w-8 rounded-lg border border-border bg-card flex items-center justify-center text-foreground disabled:opacity-40 hover:bg-muted cursor-pointer disabled:cursor-not-allowed"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="hidden sm:flex items-center gap-1.5">
                <span>Rows per page</span>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentPage(1);
                  }}
                  aria-label="Rows per page"
                  className="h-8 px-2 rounded-lg bg-card border border-border text-foreground font-semibold"
                >
                  <option value={5}>5</option>
                  <option value={10}>10</option>
                  <option value={15}>15</option>
                  <option value={25}>25</option>
                </select>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
