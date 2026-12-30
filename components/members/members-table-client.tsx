"use client";

import { useState, useMemo, useRef, type ComponentProps, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  Clock,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Users,
  CheckCircle2,
  SlidersHorizontal,
  Layers,
  Sparkles,
  X,
  LayoutGrid,
  List,
  Phone,
} from "lucide-react";
import {
  ExpandableMemberCard,
  MemberCardGrid,
  formatTelHref,
  formatWhatsAppHref,
  getInitials,
  getMemberCardStatusMeta,
  type ExpandableMemberFact,
  type MemberStatusTone,
  type SemanticBadgeTone,
} from "@/components/ui/expandable-member-card";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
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
  hasUnknownBalanceContract?: boolean;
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
type ViewMode = "grid" | "list";

const FILTER_TITLES: Record<FilterType, string> = {
  all: "All members",
  active: "Active members",
  expiring: "Expiring soon",
  expired: "Expired",
  trial: "Trial",
  unassigned: "Unassigned",
};

const TABLE_BADGE_CLASSES: Record<SemanticBadgeTone, string> = {
  success: "bg-success-bg text-success-foreground border-success-border",
  warning: "bg-warning-bg text-warning-foreground border-warning-border",
  danger:
    "bg-destructive-bg text-destructive-foreground border-destructive-border",
  info: "bg-info-bg text-info-foreground border-info-border",
  neutral: "bg-muted text-muted-foreground border-border",
};

const TABLE_AVATAR_CLASSES: Record<SemanticBadgeTone, string> = {
  success: "bg-success-bg text-success-foreground border-success-border",
  warning: "bg-warning-bg text-warning-foreground border-warning-border",
  danger:
    "bg-destructive-bg text-destructive-foreground border-destructive-border",
  info: "bg-info-bg text-info-foreground border-info-border",
  neutral: "bg-muted text-muted-foreground border-border",
};

const TABLE_EXPIRY_CLASSES: Record<"default" | "warning" | "danger" | "success", string> = {
  default: "text-foreground font-medium",
  warning: "text-warning-foreground font-semibold",
  danger: "text-destructive-foreground font-semibold",
  success: "text-success-foreground font-semibold",
};

type SemanticTone = "green" | "blue" | "amber" | "purple" | "orange" | "red";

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
  purple: {
    "--tone": "var(--chart-4)",
    "--tone-solid": "var(--chart-4)",
    "--tone-bg": "color-mix(in srgb, var(--chart-4) 11%, var(--card))",
    "--tone-edge": "color-mix(in srgb, var(--chart-4) 30%, var(--border))",
    "--tone-soft": "color-mix(in srgb, var(--chart-4) 14%, var(--card))",
  } as CSSProperties,
  orange: {
    "--tone": "var(--warning-foreground)",
    "--tone-solid": "var(--chart-3)",
    "--tone-bg": "color-mix(in srgb, var(--chart-3) 12%, var(--card))",
    "--tone-edge": "color-mix(in srgb, var(--chart-3) 32%, var(--border))",
    "--tone-soft": "color-mix(in srgb, var(--chart-3) 15%, var(--card))",
  } as CSSProperties,
  red: {
    "--tone": "var(--destructive-foreground)",
    "--tone-solid": "var(--destructive)",
    "--tone-bg": "var(--destructive-bg)",
    "--tone-edge": "var(--destructive-border)",
    "--tone-soft": "color-mix(in srgb, var(--destructive) 13%, var(--card))",
  } as CSSProperties,
};

function MemberKpiTile({
  tone,
  label,
  value,
  icon: Icon,
  active = false,
  onClick,
}: {
  tone: SemanticTone;
  label: string;
  value: number;
  icon: typeof Users;
  active?: boolean;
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
      className={`group relative isolate overflow-hidden flex flex-col justify-between gap-1.5 sm:gap-2 min-w-0 w-full min-h-[57px] md:min-h-[71px] rounded-[14px] border p-2.5 sm:p-3 lg:px-3.5 lg:py-3 text-left shadow-[var(--shadow-card)] transition-all duration-150 ease-out motion-reduce:transition-none sm:hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)] active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
        active ? "ring-1 ring-inset ring-[var(--tone-solid)]" : ""
      }`}
    >
      {/* Top accent line matching Dashboard & Memberships */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-3 h-[2px] opacity-85"
        style={{
          background: "linear-gradient(90deg, var(--tone-solid), transparent 82%)",
        }}
      />
      {/* Subtle decorative corner ring matching Dashboard & Memberships */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-7 -bottom-10 w-24 h-24 rounded-full border opacity-[0.22] -z-10"
        style={{
          borderColor: "var(--tone-edge)",
          boxShadow: "0 0 0 12px color-mix(in srgb, var(--tone-edge) 18%, transparent)",
        }}
      />

      <div className="flex items-start justify-between gap-1.5 min-w-0">
        <span className="text-[12px] sm:text-[12.5px] font-semibold text-text-secondary leading-snug line-clamp-2 sm:truncate">
          {label}
        </span>
        <span
          className="hidden min-[360px]:inline-flex w-6 h-6 sm:w-[28px] sm:h-[28px] rounded-[7px] sm:rounded-[8px] border items-center justify-center shrink-0"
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

      <div className="text-[clamp(18px,5vw,21px)] sm:text-[24px] font-bold tracking-tight text-foreground leading-[1.1] tabular-nums [overflow-wrap:anywhere]">
        {value.toLocaleString("en-IN")}
      </div>
    </button>
  );
}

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
  status: ComponentProps<typeof ExpandableMemberCard>["status"];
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
  const router = useRouter();
  const canManageMembers = permissions?.canManageMembers ?? true;
  const canQuickImport = permissions?.canQuickImport ?? canManageMembers;
  const canViewFinancials = permissions?.canViewFinancials ?? true;

  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState<FilterType>("all");
  const [selectedBranch, setSelectedBranch] = useState<string>("all");
  const [selectedPlan, setSelectedPlan] = useState<string>("all");
  const [sortBy, setSortBy] = useState<SortType>("default");
  const [viewMode, setViewMode] = useState<ViewMode>("grid");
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
        if (
          !m.activePlan ||
          m.activePlan.isExpired ||
          m.activePlan.isUpcoming ||
          !m.activePlan.isExpiringSoon
        ) {
          return false;
        }
      } else if (activeFilterType === "expired") {
        if (!m.activePlan || !m.activePlan.isExpired) return false;
      } else if (activeFilterType === "trial") {
        if (
          !m.activePlan ||
          m.activePlan.isExpired ||
          m.activePlan.isUpcoming ||
          !m.activePlan.isTrial
        ) {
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

  const hasFilterSelections =
    activeFilterType !== "all" ||
    selectedBranch !== "all" ||
    selectedPlan !== "all";
  const hasActiveFilters =
    hasFilterSelections || sortBy !== "default" || Boolean(search.trim());
  const hasAnyContactPhone = useMemo(
    () => members.some((m) => Boolean(m.phone?.trim())),
    [members]
  );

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

  const dateColLabel =
    activeFilterType === "expired"
      ? "Expired"
      : activeFilterType === "trial"
      ? "Trial ends"
      : "Expiry";

  const statusChips: Array<{ id: FilterType; label: string; count: number }> = [
    { id: "all", label: "All", count: stats.total },
    { id: "active", label: "Active", count: stats.active },
    { id: "expiring", label: "Expiring", count: stats.expiring },
    { id: "expired", label: "Expired", count: stats.expired },
    ...(stats.trial > 0 ? [{ id: "trial" as const, label: "Trial", count: stats.trial }] : []),
    ...(stats.unassigned > 0
      ? [{ id: "unassigned" as const, label: "Unassigned", count: stats.unassigned }]
      : []),
  ];

  function renderMemberCards() {
    return (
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
              onToggleExpand={(next) => setExpandedMemberId(next ? m.id : null)}
            />
          );
        })}
      </MemberCardGrid>
    );
  }

  return (
    <div className="space-y-3.5 sm:space-y-4 text-foreground">
      {/* 1. Page Header: Heading left + Add member primary (& Quick Migration secondary) right */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h1 className="text-[22px] sm:text-[26px] font-bold tracking-tight text-foreground truncate leading-tight">
            Members
          </h1>
          {isMultiBranch && (
            <p className="hidden sm:block text-[12.5px] text-muted-foreground truncate mt-0.5">
              {selectedBranch === "all"
                ? `All branches (${branches.length})`
                : selectedBranch}
            </p>
          )}
        </div>

        {(canManageMembers || canQuickImport) && (
          <div className="flex items-center gap-2 shrink-0">
            {canQuickImport && (
              <BulkImportModal
                gymId={gymId}
                branchId={quickImportInitialBranchId}
                branches={resolvedQuickImportBranches}
                plans={plans.map((p) => ({ ...p, isActive: true }))}
                compactIconOnMobile
                triggerLabel="Quick Migration"
                triggerAriaLabel="Quick Migration"
                triggerClassName="min-h-[44px] min-w-[44px] w-11 md:w-auto px-0 md:px-3.5 inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-card hover:bg-hover text-foreground border border-border-strong text-[13px] font-semibold shadow-[var(--shadow-card)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            )}
            {canManageMembers && (
              <QuickEnrollModal
                gymId={gymId}
                branchId={effectiveBranchId}
                branches={branches}
                plans={plans}
                compactIconOnMobile
                triggerLabel="Add member"
                triggerAriaLabel="Add member"
                triggerClassName="min-h-[44px] min-w-[44px] w-11 md:w-auto px-0 md:px-3.5 inline-flex items-center justify-center gap-1.5 rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground border border-primary text-[13px] font-semibold shadow-[var(--shadow-card)] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            )}
          </div>
        )}
      </div>

      {/* 2. Colored KPI Grid matching Dashboard & Memberships */}
      <section
        aria-label="Member summary"
        className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(136px,1fr))] gap-2 sm:gap-2.5 lg:gap-3"
      >
        <MemberKpiTile
          tone="blue"
          label="Total members"
          value={stats.total}
          icon={Users}
          active={activeFilterType === "all"}
          onClick={() => handleFilterSelect("all")}
        />
        <MemberKpiTile
          tone="green"
          label="Active members"
          value={stats.active}
          icon={CheckCircle2}
          active={activeFilterType === "active"}
          onClick={() => handleFilterSelect("active")}
        />
        <MemberKpiTile
          tone="amber"
          label="Expiring soon"
          value={stats.expiring}
          icon={Clock}
          active={activeFilterType === "expiring"}
          onClick={() => handleFilterSelect("expiring")}
        />
        <MemberKpiTile
          tone="red"
          label="Expired"
          value={stats.expired}
          icon={AlertCircle}
          active={activeFilterType === "expired"}
          onClick={() => handleFilterSelect("expired")}
        />
        {stats.trial > 0 && (
          <MemberKpiTile
            tone="purple"
            label="Trial"
            value={stats.trial}
            icon={Sparkles}
            active={activeFilterType === "trial"}
            onClick={() => handleFilterSelect("trial")}
          />
        )}
        {stats.unassigned > 0 && (
          <MemberKpiTile
            tone="orange"
            label="Unassigned"
            value={stats.unassigned}
            icon={Layers}
            active={activeFilterType === "unassigned"}
            onClick={() => handleFilterSelect("unassigned")}
          />
        )}
      </section>

      {/* 3. Search & Filters Toolbar (~44px height, 8px gap, one row across all viewports) */}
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
                setExpandedMemberId(null);
                setCurrentPage(1);
              }}
              placeholder="Search by name or phone"
              aria-label="Search members"
              className="w-full h-11 pl-9 pr-9 rounded-[10px] bg-input-bg border border-border-strong text-[13.5px] sm:text-[14px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-ring transition-colors"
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
            aria-pressed={showFilters || hasFilterSelections}
            aria-label="Filters"
            className={`h-11 px-3 sm:px-3.5 inline-flex items-center justify-center gap-1.5 rounded-[10px] border text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              showFilters || hasFilterSelections
                ? "bg-accent text-accent-foreground border-primary"
                : "bg-card text-foreground hover:bg-hover border-border-strong"
            }`}
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Filters</span>
            {hasFilterSelections && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-primary shrink-0"
                aria-hidden="true"
              />
            )}
          </button>
        </div>

        {/* Expandable Filter Panel */}
        {showFilters && (
          <div
            id="members-filter-panel"
            className="p-3 sm:p-3.5 rounded-[10px] bg-card border border-border shadow-[var(--shadow-card)] space-y-3"
          >
            {/* Status Filter Chips */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by status">
              {statusChips.map((chip) => {
                const isSelected = activeFilterType === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => handleFilterSelect(chip.id)}
                    aria-pressed={isSelected}
                    className={`min-h-[34px] px-2.5 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      isSelected
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-muted text-text-secondary border-border hover:bg-hover hover:text-foreground"
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span
                      className={`tabular-nums ${
                        isSelected ? "text-primary-foreground/85" : "text-muted-foreground"
                      }`}
                    >
                      {chip.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Plan, Branch & Reset Row */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-divider">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-text-secondary">
                  <span>Plan</span>
                  <div className="w-[165px]">
                    <select
                      value={selectedPlan}
                      onChange={(e) => {
                        setSelectedPlan(e.target.value);
                        setExpandedMemberId(null);
                        setCurrentPage(1);
                      }}
                      aria-label="Filter by plan"
                      className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-[12.5px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                    >
                      <option value="all" className="bg-popover text-popover-foreground">All plans</option>
                      {planFilterOptions.map((name) => (
                        <option key={name} value={name} className="bg-popover text-popover-foreground">
                          {name}
                        </option>
                      ))}
                      {stats.unassigned > 0 && (
                        <option value="__unassigned__" className="bg-popover text-popover-foreground">
                          No plan assigned
                        </option>
                      )}
                    </select>
                  </div>
                </div>

                {isMultiBranch && (
                  <div className="inline-flex items-center gap-1.5 text-[12px] font-medium text-text-secondary">
                    <span>Branch</span>
                    <div className="w-[155px]">
                      <select
                        value={selectedBranch}
                        onChange={(e) => {
                          setSelectedBranch(e.target.value);
                          setExpandedMemberId(null);
                          setCurrentPage(1);
                        }}
                        aria-label="Filter by branch"
                        className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-[12.5px] font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                      >
                        <option value="all" className="bg-popover text-popover-foreground">All branches</option>
                        {branches.map((b) => (
                          <option key={b.name} value={b.name} className="bg-popover text-popover-foreground">
                            {b.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-[12px] font-semibold text-primary hover:underline cursor-pointer"
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 4. Member Count + Sort Control + Desktop-Only Grid/List Switcher */}
      <div
        id="members-results-heading"
        ref={resultsHeadingRef}
        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 min-h-[36px]"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <h2 className="text-[14.5px] sm:text-[15.5px] font-bold text-foreground tracking-tight truncate">
            {FILTER_TITLES[activeFilterType]}
            <span className="font-medium text-muted-foreground tabular-nums">
              {" "}· {filteredMembers.length}
            </span>
          </h2>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-[12px] font-semibold text-primary hover:underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Reset
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0 ml-auto">
          {/* Sort Control */}
          <div className="w-[140px] sm:w-[155px]">
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as SortType);
                setExpandedMemberId(null);
                setCurrentPage(1);
              }}
              aria-label="Sort members"
              className="w-full h-9 px-2.5 rounded-[10px] border border-input bg-input-bg text-[12.5px] font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              <option value="default" className="bg-popover text-popover-foreground">Recent</option>
              <option value="name" className="bg-popover text-popover-foreground">Name</option>
              {canViewFinancials && (
                <option value="due" className="bg-popover text-popover-foreground">Highest dues</option>
              )}
            </select>
          </div>

          {/* Desktop-only Grid / List View Switcher (>= 1024px) */}
          <div
            className="hidden lg:inline-flex items-center rounded-[9px] border border-border bg-muted p-[3px] gap-[2px] h-9 shrink-0"
            role="group"
            aria-label="View mode"
          >
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              aria-pressed={viewMode === "grid"}
              title="Grid view"
              className={`h-full px-2.5 rounded-[6px] inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewMode === "grid"
                  ? "bg-card text-foreground shadow-[var(--shadow-card)]"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Grid</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode("list");
                setExpandedMemberId(null);
              }}
              aria-pressed={viewMode === "list"}
              title="List view"
              className={`h-full px-2.5 rounded-[6px] inline-flex items-center justify-center gap-1.5 text-[12px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                viewMode === "list"
                  ? "bg-card text-foreground shadow-[var(--shadow-card)]"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <List className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>List</span>
            </button>
          </div>
        </div>
      </div>

      {/* 5. Directory View: Keeps redesigned Grid / Desktop Table structure visible even when empty */}
      {filteredMembers.length === 0 ? (
        <div className="space-y-3">
          {viewMode === "list" && (
            <div className="hidden lg:block rounded-[14px] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="bg-card-elevated border-b border-border-strong text-[12px] font-semibold text-text-secondary tracking-[0.01em]">
                    <th scope="col" className="py-2.5 pl-4 pr-3">
                      Member
                    </th>
                    <th scope="col" className="hidden xl:table-cell py-2.5 px-3">
                      Membership plan
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      Status
                    </th>
                    <th scope="col" className="py-2.5 px-3">
                      {dateColLabel}
                    </th>
                    {canViewFinancials && (
                      <th scope="col" className="py-2.5 px-3 text-right">
                        Pending dues
                      </th>
                    )}
                    <th scope="col" className="py-2.5 px-3 text-center">
                      Contact
                    </th>
                    <th scope="col" className="py-2.5 pl-2 pr-4 w-10">
                      <span className="sr-only">Profile</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td
                      colSpan={canViewFinancials ? 7 : 6}
                      className="py-8 px-4 text-center"
                    >
                      <div className="inline-flex flex-col items-center gap-1.5 max-w-sm">
                        <span className="w-9 h-9 rounded-[10px] bg-accent text-accent-foreground border border-border flex items-center justify-center">
                          <Users className="w-4 h-4" aria-hidden="true" />
                        </span>
                        <h3 className="text-[14.5px] font-bold text-foreground">
                          {members.length === 0 ? "No members yet" : "No matching members"}
                        </h3>
                        <p className="text-[13px] text-muted-foreground">
                          {members.length === 0
                            ? "Add your first member or import existing records to populate this directory."
                            : "Try adjusting your search query or clearing active filters."}
                        </p>
                        {members.length > 0 && hasActiveFilters && (
                          <button
                            type="button"
                            onClick={resetAllFilters}
                            className="mt-2 min-h-[36px] px-3.5 rounded-[9px] bg-primary text-primary-foreground text-[12.5px] font-semibold hover:bg-primary-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            Reset filters
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          <div
            className={`rounded-[14px] border border-border bg-card shadow-[var(--shadow-card)] px-4 py-5 sm:px-5 sm:py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              viewMode === "list" ? "lg:hidden" : ""
            }`}
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <span className="w-10 h-10 rounded-[10px] bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                <Users className="w-4.5 h-4.5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <h3 className="text-[14.5px] font-bold text-foreground">
                  {members.length === 0 ? "No members yet" : "No matching members"}
                </h3>
                <p className="text-[13px] text-muted-foreground mt-0.5">
                  {members.length === 0
                    ? "Add your first member or import existing records."
                    : "Try adjusting your search query or clearing active filters."}
                </p>
              </div>
            </div>
            {members.length > 0 && hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="min-h-[40px] px-4 rounded-[10px] bg-primary text-primary-foreground text-[13px] font-semibold hover:bg-primary-hover transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* 6. Compact Expandable Member Cards (Grid / Mobile / Tablet) & Full-Width Table (Desktop List) */}
          {viewMode === "grid" ? (
            renderMemberCards()
          ) : (
            <>
              <div className="lg:hidden">{renderMemberCards()}</div>

              <div className="hidden lg:block rounded-[14px] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="bg-card-elevated border-b border-border-strong text-[12px] font-semibold text-text-secondary tracking-[0.01em]">
                        <th scope="col" className="py-2.5 pl-4 pr-3">
                          Member
                        </th>
                        <th scope="col" className="hidden xl:table-cell py-2.5 px-3">
                          Membership plan
                        </th>
                        <th scope="col" className="py-2.5 px-3">
                          Status
                        </th>
                        <th scope="col" className="py-2.5 px-3">
                          {dateColLabel}
                        </th>
                        {canViewFinancials && (
                          <th scope="col" className="py-2.5 px-3 text-right">
                            Pending dues
                          </th>
                        )}
                        {hasAnyContactPhone && (
                          <th scope="col" className="py-2.5 px-3 text-center">
                            Contact
                          </th>
                        )}
                        <th scope="col" className="py-2.5 pl-2 pr-4 w-10">
                          <span className="sr-only">Profile</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedMembers.map((m) => {
                        const cardProps = getMemberCardPresentation(m);
                        const statusMeta = getMemberCardStatusMeta(
                          cardProps.status as MemberStatusTone
                        );
                        const displayName = m.fullName.trim() || "Unnamed member";
                        const initials = getInitials(displayName);
                        const profileHref = `/app/${gymId}/members/${m.id}`;
                        const telHref = formatTelHref(m.phone);
                        const waHref = formatWhatsAppHref(m.phone);
                        const hasPositiveDue =
                          cardProps.pendingBalance !== undefined &&
                          cardProps.pendingBalance > 0;
                        const planText = m.activePlan?.name?.trim() || null;

                        return (
                          <tr
                            key={m.id}
                            tabIndex={0}
                            aria-label={`Open ${displayName} profile`}
                            onClick={(e) => {
                              const target = e.target as HTMLElement;
                              if (target.closest("a, button")) return;
                              router.push(profileHref);
                            }}
                            onKeyDown={(e) => {
                              if (e.target !== e.currentTarget) return;
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                router.push(profileHref);
                              }
                            }}
                            className="group border-b border-divider last:border-b-0 even:bg-muted/20 hover:bg-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          >
                            {/* Member Identity */}
                            <td className="py-2.5 pl-4 pr-3 min-w-[200px]">
                              <div className="flex items-center gap-2.5 min-w-0">
                                {m.avatarUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={m.avatarUrl}
                                    alt={displayName}
                                    className="w-9 h-9 rounded-[10px] object-cover border border-border shrink-0"
                                  />
                                ) : (
                                  <span
                                    aria-hidden="true"
                                    className={`w-9 h-9 rounded-[10px] border text-[12px] font-bold inline-flex items-center justify-center shrink-0 ${TABLE_AVATAR_CLASSES[statusMeta.tone]}`}
                                  >
                                    {initials}
                                  </span>
                                )}
                                <div className="min-w-0">
                                  <Link
                                    href={profileHref}
                                    className="block text-[13.5px] font-semibold text-foreground group-hover:text-primary transition-colors truncate"
                                  >
                                    {displayName}
                                  </Link>
                                  <div className="text-[12px] text-muted-foreground truncate">
                                    <span className="xl:hidden">
                                      {planText || "No plan"}
                                      {isMultiBranch ? " · " : ""}
                                    </span>
                                    {isMultiBranch ? (
                                      <span>{m.branchName}</span>
                                    ) : (
                                      m.phone?.trim() && (
                                        <span className="hidden xl:inline tabular-nums">
                                          {m.phone.trim()}
                                        </span>
                                      )
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>

                            {/* Membership Plan (xl+) */}
                            <td className="hidden xl:table-cell py-2.5 px-3">
                              {planText ? (
                                <span className="text-[13px] font-medium text-foreground truncate block max-w-[200px]">
                                  {planText}
                                </span>
                              ) : (
                                <span className="text-[12.5px] text-muted-foreground">
                                  No plan assigned
                                </span>
                              )}
                            </td>

                            {/* Status Badge */}
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[12px] font-semibold leading-none ${TABLE_BADGE_CLASSES[statusMeta.tone]}`}
                              >
                                <span
                                  className="w-1.5 h-1.5 rounded-full bg-current shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{statusMeta.label}</span>
                              </span>
                            </td>

                            {/* Expiry / Dates */}
                            <td className="py-2.5 px-3 whitespace-nowrap tabular-nums text-[12.5px]">
                              {cardProps.expiryValue ? (
                                <span className={TABLE_EXPIRY_CLASSES[cardProps.expiryTone]}>
                                  {m.activePlan?.isUpcoming
                                    ? `Starts ${cardProps.expiryValue}`
                                    : cardProps.expiryValue}
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>

                            {/* Pending Dues */}
                            {canViewFinancials && (
                              <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums text-[13px]">
                                {hasPositiveDue && cardProps.pendingBalance !== undefined ? (
                                  <div className="inline-flex flex-col items-end">
                                    <span className="font-bold text-warning-foreground">
                                      ₹{cardProps.pendingBalance.toLocaleString("en-IN")}
                                    </span>
                                    {m.hasUnknownBalanceContract && (
                                      <span className="text-[11px] font-medium text-muted-foreground">
                                        + unconfirmed balance
                                      </span>
                                    )}
                                  </div>
                                ) : m.activePlan && m.isBalanceKnown === false ? (
                                  <span className="text-[12px] text-muted-foreground">
                                    Not recorded
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">—</span>
                                )}
                              </td>
                            )}

                            {/* Contact Actions */}
                            {hasAnyContactPhone && (
                              <td className="py-2.5 px-3 whitespace-nowrap">
                                <div className="flex items-center justify-center gap-1.5">
                                  {telHref ? (
                                    <a
                                      href={telHref}
                                      onClick={(e) => e.stopPropagation()}
                                      aria-label={`Call ${displayName}`}
                                      title={`Call ${displayName}`}
                                      className="w-9 h-9 rounded-[9px] border border-info-border bg-info-bg text-info-foreground hover:border-info inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                      <Phone className="w-4 h-4" aria-hidden="true" />
                                    </a>
                                  ) : (
                                    <span
                                      aria-hidden="true"
                                      className="w-9 h-9 rounded-[9px] border border-border bg-muted/50 text-muted-foreground/40 inline-flex items-center justify-center"
                                    >
                                      <Phone className="w-4 h-4" />
                                    </span>
                                  )}

                                  {waHref ? (
                                    <a
                                      href={waHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      aria-label={`WhatsApp ${displayName}`}
                                      title={`WhatsApp ${displayName}`}
                                      className="w-9 h-9 rounded-[9px] border border-success-border bg-success-bg text-success-foreground hover:border-success inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                    >
                                      <WhatsAppIcon className="w-4 h-4" aria-hidden="true" />
                                    </a>
                                  ) : (
                                    <span
                                      aria-hidden="true"
                                      className="w-9 h-9 rounded-[9px] border border-border bg-muted/50 text-muted-foreground/40 inline-flex items-center justify-center"
                                    >
                                      <WhatsAppIcon className="w-4 h-4" />
                                    </span>
                                  )}
                                </div>
                              </td>
                            )}

                            {/* Profile Chevron */}
                            <td className="py-2.5 pl-2 pr-4 text-right">
                              <Link
                                href={profileHref}
                                aria-label={`View ${displayName} profile`}
                                className="inline-flex items-center justify-center w-8 h-8 rounded-md text-muted-foreground group-hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              >
                                <ChevronRight className="w-4 h-4" aria-hidden="true" />
                              </Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* 7. Pagination Footer */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 text-[12.5px] text-muted-foreground">
            <div>
              Showing{" "}
              <span className="font-semibold text-foreground tabular-nums">
                {startIndex}–{endIndex}
              </span>{" "}
              of{" "}
              <span className="font-semibold text-foreground tabular-nums">
                {filteredMembers.length}
              </span>{" "}
              members
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => {
                    setExpandedMemberId(null);
                    setCurrentPage((p) => Math.max(1, p - 1));
                  }}
                  aria-label="Previous page"
                  className="h-9 w-9 rounded-[9px] border border-border-strong bg-card flex items-center justify-center text-foreground disabled:opacity-40 hover:bg-hover transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <span className="px-2 text-[12.5px] text-muted-foreground tabular-nums whitespace-nowrap">
                  <strong className="font-semibold text-foreground">{safePage}</strong> of{" "}
                  {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => {
                    setExpandedMemberId(null);
                    setCurrentPage((p) => Math.min(totalPages, p + 1));
                  }}
                  aria-label="Next page"
                  className="h-9 w-9 rounded-[9px] border border-border-strong bg-card flex items-center justify-center text-foreground disabled:opacity-40 hover:bg-hover transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div className="hidden sm:flex items-center gap-1.5">
                <span>Rows per page</span>
                <div className="w-[74px]">
                  <select
                    value={String(pageSize)}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setExpandedMemberId(null);
                      setCurrentPage(1);
                    }}
                    aria-label="Rows per page"
                    className="w-full h-9 px-2 rounded-[10px] border border-input bg-input-bg text-[12.5px] font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                  >
                    <option value="5" className="bg-popover text-popover-foreground">5</option>
                    <option value="10" className="bg-popover text-popover-foreground">10</option>
                    <option value="15" className="bg-popover text-popover-foreground">15</option>
                    <option value="25" className="bg-popover text-popover-foreground">25</option>
                  </select>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
