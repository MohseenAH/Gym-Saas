"use client";

import { useMemo, useRef, useState, startTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Layers,
  Search,
  Sparkles,
  Tag,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import {
  ExpandableMemberCard,
  MemberCardGrid,
  type ExpandableMemberFact,
  type MemberStatusTone,
} from "@/components/ui/expandable-member-card";
import { formatDisplayDate } from "@/lib/member-form-utils";
import { getTodayIST } from "@/lib/utils";
import { OfferItem } from "@/lib/validations/offers";
import {
  ManageMembershipModal,
  MembershipPlanOption,
} from "./manage-membership-modal";
import {
  PlansManagerClient,
  PlanDetailItem,
} from "./plans-manager-client";
import {
  AssignMembershipModal,
  AssignableMember,
} from "./assign-membership-modal";
import {
  BulkAssignModal,
  AssignableUnassignedMember,
} from "./bulk-assign-modal";
import { RenewMembershipModal } from "@/components/members/renew-membership-modal";

export interface MembershipItem {
  id: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  memberEmail?: string | null;
  branchId: string;
  branchName: string;
  planId: string;
  planName: string;
  planPrice: number;
  durationDays: number;
  startDate: string;
  endDate: string;
  status: "active" | "expired" | "frozen" | "cancelled";
  isUpcoming?: boolean;
  isBalanceKnown?: boolean;
  daysRemaining: number;
  isExpiringSoon: boolean;
  totalPaid: number;
  totalDue: number | null;
  notes?: string | null;
  memberCode?: string;
  offerTitle?: string;
  discountAmount?: number;
  finalPrice?: number;
  isTrial?: boolean;
}

interface MembershipsClientProps {
  gymId: string;
  memberships: MembershipItem[];
  unassignedMembers?: AssignableUnassignedMember[];
  plans: MembershipPlanOption[];
  detailedPlans?: PlanDetailItem[];
  branches?: { id: string; name: string }[];
  membersList?: AssignableMember[];
  canManagePlans?: boolean;
  offers?: OfferItem[];
  canManageOffers?: boolean;
  offersUnavailable?: boolean;
  canManageMembers?: boolean;
  selectedBranchId?: string;
  branchName?: string;
  initialTab?: "contracts" | "plans" | "unassigned" | "active" | "expired";
}

type MainViewMode = "overview" | "plans";
type MembershipFilterTab =
  | "all"
  | "active"
  | "trial"
  | "expiring"
  | "expired"
  | "unassigned"
  | "pending";

type DirectoryRecord =
  | { kind: "contract"; membership: MembershipItem }
  | { kind: "unassigned"; member: AssignableUnassignedMember };

const CHART_COLOR_VARS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-3)",
  "var(--chart-6)",
];

function getInitialFilterTab(
  initialTab: MembershipsClientProps["initialTab"]
): MembershipFilterTab {
  if (initialTab === "unassigned") return "unassigned";
  if (initialTab === "expired") return "expired";
  if (initialTab === "active") return "all";
  return "all";
}

export function MembershipsClient({
  gymId,
  memberships,
  unassignedMembers = [],
  plans,
  detailedPlans = [],
  branches = [],
  membersList = [],
  canManagePlans = true,
  offers = [], canManageOffers = false, offersUnavailable = false,
  canManageMembers = true,
  selectedBranchId,
  initialTab = "active",
}: MembershipsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const recordsSectionRef = useRef<HTMLElement | null>(null);

  const requestedView = searchParams.get("view");
  const initialViewMode: MainViewMode =
    requestedView === "plans" || initialTab === "plans" ? "plans" : "overview";

  const [viewMode, setViewMode] = useState<MainViewMode>(initialViewMode);
  const [prevRequestedView, setPrevRequestedView] = useState<string | null>(
    requestedView
  );
  if (requestedView !== prevRequestedView) {
    setPrevRequestedView(requestedView);
    if (requestedView === "plans" || initialTab === "plans") {
      setViewMode("plans");
    } else if (requestedView === "all" || requestedView === "overview") {
      setViewMode("overview");
    }
  }

  const [filterTab, setFilterTab] = useState<MembershipFilterTab>(() =>
    getInitialFilterTab(initialTab)
  );
  const [selectedPlanFilterId, setSelectedPlanFilterId] = useState<
    string | null
  >(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;



  // Modals state
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [manageModalOpen, setManageModalOpen] = useState(false);
  const [bulkAssignModalOpen, setBulkAssignModalOpen] = useState(false);
  const [targetMembership, setTargetMembership] =
    useState<MembershipItem | null>(null);
  const [renewTargetMembership, setRenewTargetMembership] =
    useState<MembershipItem | null>(null);
  const [preselectedMemberId, setPreselectedMemberId] = useState<
    string | undefined
  >(undefined);
  const [notification, setNotification] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const isMultiBranch = branches.length > 1;

  function handleSwitchView(mode: MainViewMode) {
    setViewMode(mode);
    const params = new URLSearchParams(window.location.search);
    if (mode === "plans") {
      params.set("view", "plans");
    } else {
      params.delete("view");
    }
    const newQuery = params.toString() ? `?${params.toString()}` : "";
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${newQuery}`
    );
  }

  function showMessage(type: "success" | "error", text: string) {
    setNotification({ type, text });
    setTimeout(() => setNotification(null), 4000);
  }

  const availablePlansCount = useMemo(
    () => detailedPlans.filter((p) => p.isActive).length,
    [detailedPlans]
  );

  // Visible plans for distribution & overview list: active plans or archived plans with active members
  const visiblePlans = useMemo(
    () =>
      detailedPlans.filter((p) => p.isActive || p.activeSubscribersCount > 0),
    [detailedPlans]
  );

  const totalPlanSubscribers = useMemo(
    () => visiblePlans.reduce((sum, p) => sum + p.activeSubscribersCount, 0),
    [visiblePlans]
  );

  const liveOffers = useMemo(() => {
    const today = getTodayIST();
    return offers.filter((o) => {
      if (!o.isActive || (o.validFrom && o.validFrom > today)) return false;
      if (selectedBranchId && o.applicableBranchIds?.length && !o.applicableBranchIds.includes(selectedBranchId)) return false;
      if (o.validUntil && o.validUntil < today) {
        return false;
      }
      return true;
    });
  }, [offers, selectedBranchId]);

  const stats = useMemo(() => {
    let active = 0;
    let trial = 0;
    let expiring = 0;
    let expired = 0;
    let pendingPayment = 0;

    memberships.forEach((m) => {
      const isTrial =
        m.isTrial ??
        (m.planPrice === 0 || m.planName.toLowerCase().includes("trial"));

      if (m.status === "active" && !m.isUpcoming) {
        if (isTrial) {
          trial++;
        } else {
          active++;
        }
        if (m.isExpiringSoon) {
          expiring++;
        }
      } else if (m.status === "expired") {
        expired++;
      }

      if (
        m.status !== "cancelled" &&
        m.status !== "frozen" &&
        m.isBalanceKnown !== false &&
        typeof m.totalDue === "number" &&
        m.totalDue > 0
      ) {
        pendingPayment++;
      }
    });

    return {
      total: memberships.length,
      active,
      trial,
      expiring,
      expired,
      pendingPayment,
    };
  }, [memberships]);

  const filteredMemberships = useMemo(() => {
    return memberships.filter((m) => {
      const isTrial =
        m.isTrial ??
        (m.planPrice === 0 || m.planName.toLowerCase().includes("trial"));

      if (filterTab === "unassigned") {
        return false;
      } else if (filterTab === "active") {
        if (m.status !== "active" || m.isUpcoming || isTrial) return false;
      } else if (filterTab === "trial") {
        if (!isTrial || m.status !== "active" || m.isUpcoming) return false;
      } else if (filterTab === "expiring") {
        if (!m.isExpiringSoon || m.status !== "active" || m.isUpcoming) return false;
      } else if (filterTab === "expired") {
        if (m.status !== "expired") return false;
      } else if (filterTab === "pending") {
        if (
          m.status === "cancelled" ||
          m.status === "frozen" ||
          m.isBalanceKnown === false ||
          typeof m.totalDue !== "number" ||
          m.totalDue <= 0
        ) {
          return false;
        }
      }

      if (selectedPlanFilterId && m.planId !== selectedPlanFilterId) {
        return false;
      }

      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const matches =
          m.memberName.toLowerCase().includes(term) ||
          m.memberPhone.includes(term) ||
          m.planName.toLowerCase().includes(term) ||
          m.branchName.toLowerCase().includes(term);
        if (!matches) return false;
      }

      return true;
    });
  }, [memberships, filterTab, selectedPlanFilterId, searchTerm]);

  const filteredUnassignedMembers = useMemo(() => {
    if (selectedPlanFilterId) return [];
    if (filterTab !== "all" && filterTab !== "unassigned") return [];
    const term = searchTerm.toLowerCase().trim();
    if (!term) return unassignedMembers;
    return unassignedMembers.filter(
      (m) =>
        m.fullName.toLowerCase().includes(term) || m.phone.includes(term)
    );
  }, [unassignedMembers, filterTab, selectedPlanFilterId, searchTerm]);

  const combinedRecords = useMemo<DirectoryRecord[]>(() => {
    const contractRows: DirectoryRecord[] = filteredMemberships.map((m) => ({
      kind: "contract",
      membership: m,
    }));
    const unassignedRows: DirectoryRecord[] = filteredUnassignedMembers.map(
      (m) => ({
        kind: "unassigned",
        member: m,
      })
    );
    return [...contractRows, ...unassignedRows];
  }, [filteredMemberships, filteredUnassignedMembers]);

  const totalPages = Math.ceil(combinedRecords.length / itemsPerPage) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRecords = useMemo(() => {
    const start = (safePage - 1) * itemsPerPage;
    return combinedRecords.slice(start, start + itemsPerPage);
  }, [combinedRecords, safePage]);

  const selectedPlanObject = useMemo(
    () =>
      selectedPlanFilterId
        ? detailedPlans.find((p) => p.id === selectedPlanFilterId) || null
        : null,
    [selectedPlanFilterId, detailedPlans]
  );

  const bulkPlans = useMemo(() => {
    if (detailedPlans && detailedPlans.length > 0) {
      return detailedPlans.map((p) => ({
        id: p.id,
        name: p.name,
        price: p.price,
        durationDays: p.durationDays,
        branchId: p.branchId,
        isActive: p.isActive,
      }));
    }
    return plans.map((p) => ({
      id: p.id,
      name: p.name,
      price: p.price,
      durationDays: p.durationDays,
      branchId: selectedBranchId || "",
      isActive: true,
    }));
  }, [detailedPlans, plans, selectedBranchId]);

  function handleOpenManagePlan(membership: MembershipItem) {
    setTargetMembership(membership);
    setManageModalOpen(true);
  }

  function handleKpiFilterToggle(targetTab: MembershipFilterTab) {
    setSelectedPlanFilterId(null);
    setFilterTab((prev) => (prev === targetTab ? "all" : targetTab));
    setCurrentPage(1);
    recordsSectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  function handleViewPlanMembers(planId: string) {
    setSelectedPlanFilterId((prev) => (prev === planId ? null : planId));
    setFilterTab("all");
    setCurrentPage(1);
    recordsSectionRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  // Compute SVG donut ring segments using semantic --chart-1..6 colors
  const donutSegments = useMemo(() => {
    if (totalPlanSubscribers === 0) return [];
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    return visiblePlans
      .map((plan, idx) => ({ plan, color: CHART_COLOR_VARS[idx % CHART_COLOR_VARS.length] }))
      .filter(({ plan }) => plan.activeSubscribersCount > 0)
      .map(({ plan, color }) => {
        const fraction = plan.activeSubscribersCount / totalPlanSubscribers;
        const length = fraction * circumference;
        const segment = {
          id: plan.id,
          name: plan.name,
          count: plan.activeSubscribersCount,
          color,
          dasharray: `${length} ${circumference - length}`,
          dashoffset: -offset,
        };
        offset += length;
        return segment;
      });
  }, [visiblePlans, totalPlanSubscribers]);

  return (
    <div className="space-y-4 text-foreground">
      {notification && (
        <div
          role="status"
          className={`px-3.5 py-2.5 rounded-[var(--radius)] border text-xs font-semibold flex items-center justify-between gap-3 ${
            notification.type === "success"
              ? "bg-success-bg border-success-border text-success-foreground"
              : "bg-destructive-bg border-destructive-border text-destructive-foreground"
          }`}
        >
          <span>{notification.text}</span>
          <button
            type="button"
            onClick={() => setNotification(null)}
            className="underline hover:opacity-80 cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* PAGE HEADER & PILLTABS */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              Memberships
            </h1>
          </div>

          {canManageMembers && viewMode === "overview" && (
            <div className="flex items-center gap-2 flex-wrap">
              {unassignedMembers.length > 0 && (
                <button
                  type="button"
                  onClick={() => setBulkAssignModalOpen(true)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg border border-warning-border bg-warning-bg text-warning-foreground text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Bulk assign ({unassignedMembers.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setPreselectedMemberId(undefined);
                  setAssignModalOpen(true);
                }}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5 shrink-0" />
                <span>Assign plan</span>
              </button>
            </div>
          )}
        </div>

        <nav
          role="tablist"
          aria-label="Membership sections"
          className="inline-flex max-w-full p-1 rounded-[var(--radius)] border border-border bg-muted gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "overview"}
            onClick={() => handleSwitchView("overview")}
            className={`min-h-[36px] px-3 sm:px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === "overview"
                ? "bg-card text-foreground shadow-[var(--shadow-card)]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            <span>Overview</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "plans"}
            onClick={() => handleSwitchView("plans")}
            className={`min-h-[36px] px-3 sm:px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              viewMode === "plans"
                ? "bg-card text-foreground shadow-[var(--shadow-card)]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <Tag className="w-3.5 h-3.5 shrink-0" />
            <span>Plans &amp; Offers</span>
          </button>
        </nav>
      </div>

      {/* TAB 2: PLANS & OFFERS */}
      {viewMode === "plans" && (
        <PlansManagerClient
          gymId={gymId}
          plans={detailedPlans}
          branches={branches}
          canManagePlans={canManagePlans}
          selectedBranchId={selectedBranchId}
          isMultiBranch={isMultiBranch}
          offers={offers}
          canManageOffers={canManageOffers}
          offersUnavailable={offersUnavailable}
        />
      )}

      {/* TAB 1: OVERVIEW */}
      {viewMode === "overview" && (
        <div className="space-y-4">
          {/* Compact Responsive KPIs (B-Inline mobile, Stacked desktop; conditional Trial & Unassigned) */}
          <KpiGrid ariaLabel="Membership overview metrics">
            <KpiCard
              solid
              density="responsive"
              label="Membership plans"
              value={availablePlansCount}
              variant="slate"
              icon={<Layers />}
              onClick={() => handleSwitchView("plans")}
            />
            <KpiCard
              solid
              density="responsive"
              label="Active"
              value={stats.active}
              variant="green"
              icon={<CheckCircle2 />}
              active={filterTab === "active"}
              onClick={() => handleKpiFilterToggle("active")}
            />
            {stats.trial > 0 && (
              <KpiCard
                solid
                density="responsive"
                label="Trial"
                value={stats.trial}
                variant="blue"
                icon={<Clock />}
                active={filterTab === "trial"}
                onClick={() => handleKpiFilterToggle("trial")}
              />
            )}
            <KpiCard
              solid
              density="responsive"
              label="Expiring soon"
              value={stats.expiring}
              variant="amber"
              icon={<AlertTriangle />}
              active={filterTab === "expiring"}
              onClick={() => handleKpiFilterToggle("expiring")}
            />
            <KpiCard
              solid
              density="responsive"
              label="Expired"
              value={stats.expired}
              variant="red"
              icon={<XCircle />}
              active={filterTab === "expired"}
              onClick={() => handleKpiFilterToggle("expired")}
            />
            {unassignedMembers.length > 0 && (
              <KpiCard
                solid
                density="responsive"
                label="Unassigned"
                value={unassignedMembers.length}
                variant="slate"
                icon={<UserCheck />}
                active={filterTab === "unassigned"}
                onClick={() => handleKpiFilterToggle("unassigned")}
              />
            )}
          </KpiGrid>

          {visiblePlans.length === 0 ? (
            <section className="rounded-[var(--radius)] border border-border bg-card p-6 text-center shadow-[var(--shadow-card)] space-y-2.5">
              <Layers className="w-7 h-7 text-muted-foreground mx-auto" />
              <div className="space-y-1">
                <h2 className="text-base font-bold text-foreground">
                  No membership plans
                </h2>
                <p className="text-xs text-muted-foreground">
                  Create a membership plan to organize member packages and offers.
                </p>
              </div>
              {canManagePlans && (
                <button
                  type="button"
                  onClick={() => handleSwitchView("plans")}
                  className="min-h-[38px] px-4 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Tag className="w-3.5 h-3.5" />
                  <span>Plans &amp; Offers</span>
                </button>
              )}
            </section>
          ) : (
            <>
              {/* Option B Split: Plan Distribution Donut + Active Offers */}
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-3 items-start">
                {/* Plan Distribution */}
                <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
                      Plan distribution
                    </h2>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {totalPlanSubscribers} active{" "}
                      {totalPlanSubscribers === 1 ? "member" : "members"}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-[140px_minmax(0,1fr)] gap-4 items-center">
                    <div
                      className="relative w-[132px] h-[132px] mx-auto"
                      role="img"
                      aria-label={
                        visiblePlans
                          .map(
                            (p) => `${p.name}: ${p.activeSubscribersCount}`
                          )
                          .join(", ") || "No active memberships"
                      }
                    >
                      <svg
                        viewBox="0 0 140 140"
                        className="w-full h-full -rotate-90"
                      >
                        <circle
                          cx="70"
                          cy="70"
                          r="56"
                          fill="none"
                          stroke="var(--muted)"
                          strokeWidth="20"
                        />
                        {donutSegments.map((seg) => (
                          <circle
                            key={seg.id}
                            cx="70"
                            cy="70"
                            r="56"
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="20"
                            strokeDasharray={seg.dasharray}
                            strokeDashoffset={seg.dashoffset}
                          />
                        ))}
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                        <span className="text-xl font-bold text-foreground tabular-nums leading-none">
                          {totalPlanSubscribers}
                        </span>
                        <span className="text-[10px] text-muted-foreground mt-0.5">
                          Current
                        </span>
                      </div>
                    </div>

                    <div className="space-y-2 min-w-0">
                      {visiblePlans.map((plan, idx) => {
                        const swatchColor =
                          CHART_COLOR_VARS[idx % CHART_COLOR_VARS.length];
                        const pct =
                          totalPlanSubscribers > 0
                            ? Math.round(
                                (plan.activeSubscribersCount /
                                  totalPlanSubscribers) *
                                  100
                              )
                            : 0;
                        return (
                          <div
                            key={plan.id}
                            className="flex items-center gap-2 text-xs"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                              style={{ backgroundColor: swatchColor }}
                              aria-hidden="true"
                            />
                            <span className="flex-1 min-w-0 text-foreground font-medium break-words">
                              {plan.name}
                            </span>
                            <span className="font-bold text-foreground tabular-nums shrink-0">
                              {plan.activeSubscribersCount}
                            </span>
                            <span className="text-muted-foreground tabular-nums shrink-0 w-9 text-right">
                              {pct}%
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>

                {/* Active Offers Overview */}
                <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
                      Active offers
                    </h2>
                    <button
                      type="button"
                      onClick={() => handleSwitchView("plans")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-accent-foreground hover:underline cursor-pointer"
                    >
                      <span>{offersUnavailable ? "Unavailable" : liveOffers.length + " running"}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {offersUnavailable ? <p role="alert">Unable to load shared offers.</p> : liveOffers.length === 0 ? (
                    <p className="text-xs text-muted-foreground py-2">
                      No active offers right now.
                    </p>
                  ) : (
                    <div className="divide-y divide-divider">
                      {liveOffers.slice(0, 4).map((offer) => (
                        <div
                          key={offer.id}
                          className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                              <Tag className="w-3.5 h-3.5" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold text-foreground truncate">
                                {offer.title}
                              </p>
                              <p className="text-[11px] text-muted-foreground truncate">
                                {offer.applicablePlanNames?.length
                                  ? offer.applicablePlanNames.join(", ")
                                  : "All plans"}
                                {offer.validUntil
                                  ? ` · Ends ${formatDisplayDate(offer.validUntil)}`
                                  : ""}
                              </p>
                            </div>
                          </div>

                          <span className="text-xs font-bold text-success-foreground tabular-nums shrink-0">
                            {offer.discountType === "percentage"
                              ? `${offer.discountValue}% off`
                              : `₹${offer.discountValue.toLocaleString("en-IN")} off`}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {/* Current Plans List (Option B) */}
              <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-2">
                <div className="flex items-center justify-between gap-2 pb-1">
                  <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
                    Current plans
                  </h2>
                  <span className="text-xs text-muted-foreground">
                    {visiblePlans.length}{" "}
                    {visiblePlans.length === 1 ? "plan" : "plans"} shown
                  </span>
                </div>

                <div className="divide-y divide-divider">
                  {visiblePlans.map((plan, idx) => {
                    const iconColor =
                      CHART_COLOR_VARS[idx % CHART_COLOR_VARS.length];
                    const isSelectedPlan = selectedPlanFilterId === plan.id;

                    return (
                      <div
                        key={plan.id}
                        className="py-2.5 first:pt-1 last:pb-0 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1.4fr)_minmax(100px,0.8fr)_auto] items-center gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-8 h-8 rounded-lg bg-accent border border-border flex items-center justify-center shrink-0"
                            style={{ color: iconColor }}
                            aria-hidden="true"
                          >
                            <Layers className="w-4 h-4" />
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h3 className="text-xs sm:text-sm font-bold text-foreground break-words">
                                {plan.name}
                              </h3>
                              {!plan.isActive && (
                                <span className="px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold bg-muted text-muted-foreground border border-border">
                                  Archived
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {plan.durationDays} days ·{" "}
                              {plan.activeSubscribersCount}{" "}
                              {plan.activeSubscribersCount === 1
                                ? "member"
                                : "members"}
                            </p>
                          </div>
                        </div>

                        <div className="text-right sm:text-left">
                          <div className="text-sm sm:text-base font-bold text-foreground tabular-nums">
                            ₹{plan.price.toLocaleString("en-IN")}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            Plan price
                          </div>
                        </div>

                        <div className="col-span-2 sm:col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleViewPlanMembers(plan.id)}
                            aria-pressed={isSelectedPlan}
                            className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                              isSelectedPlan
                                ? "bg-primary text-primary-foreground"
                                : "text-accent-foreground hover:bg-hover"
                            }`}
                          >
                            <Users className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isSelectedPlan ? "Showing members" : "View members"}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}

          {/* Plan-Specific & Filterable Member Records (Shared ExpandableMemberCard) */}
          <section
            ref={recordsSectionRef}
            id="membership-records"
            aria-label="Membership records"
            className="space-y-3"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search member by name, phone, or plan..."
                  className="w-full min-h-[40px] pl-9 pr-8 text-xs sm:text-sm bg-input-bg border border-input rounded-lg text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchTerm("");
                      setCurrentPage(1);
                    }}
                    aria-label="Clear membership search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={filterTab}
                  onChange={(e) => {
                    setFilterTab(e.target.value as MembershipFilterTab);
                    setCurrentPage(1);
                  }}
                  aria-label="Filter membership status"
                  className="min-h-[40px] px-3 rounded-lg bg-input-bg border border-input text-xs font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="all">
                    All records ({stats.total + unassignedMembers.length})
                  </option>
                  <option value="active">Active ({stats.active})</option>
                  <option value="expiring">Expiring ({stats.expiring})</option>
                  <option value="expired">Expired ({stats.expired})</option>
                  {stats.trial > 0 && (
                    <option value="trial">Trial ({stats.trial})</option>
                  )}
                  {unassignedMembers.length > 0 && (
                    <option value="unassigned">
                      Unassigned ({unassignedMembers.length})
                    </option>
                  )}
                  {stats.pendingPayment > 0 && (
                    <option value="pending">
                      Payment pending ({stats.pendingPayment})
                    </option>
                  )}
                </select>
              </div>
            </div>

            {(selectedPlanObject || filterTab !== "all") && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {selectedPlanObject && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-accent text-accent-foreground border border-border font-semibold">
                    <span>Plan: {selectedPlanObject.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlanFilterId(null);
                        setCurrentPage(1);
                      }}
                      aria-label="Clear plan filter"
                      className="hover:opacity-75 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
                {filterTab !== "all" && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterTab("all");
                      setSelectedPlanFilterId(null);
                      setCurrentPage(1);
                    }}
                    className="text-xs font-semibold text-accent-foreground hover:underline cursor-pointer"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            )}

            {paginatedRecords.length === 0 ? (
              <div className="rounded-[var(--radius)] border border-border bg-card p-8 text-center text-xs text-muted-foreground">
                No membership records match your filters.
              </div>
            ) : (
              <MemberCardGrid>
                {paginatedRecords.map((item) => {
                  if (item.kind === "unassigned") {
                    const u = item.member;
                    const extraFacts: ExpandableMemberFact[] = canManageMembers
                      ? [
                          {
                            label: "Action",
                            value: (
                              <button
                                type="button"
                                onClick={() => {
                                  setPreselectedMemberId(u.id);
                                  setAssignModalOpen(true);
                                }}
                                className="text-accent-foreground hover:underline font-semibold cursor-pointer"
                              >
                                Assign plan
                              </button>
                            ),
                          },
                        ]
                      : [];

                    return (
                      <ExpandableMemberCard
                        key={`unassigned-${u.id}`}
                        fullName={u.fullName}
                        status="unassigned"
                        branchName={u.branchName}
                        showBranch={isMultiBranch}
                        phone={u.phone}
                        pendingBalance={null}
                        extraFacts={extraFacts}
                        profileHref={`/app/${gymId}/members/${u.id}`}
                      />
                    );
                  }

                  const m = item.membership;
                  const isTrial =
                    m.isTrial ||
                    m.planPrice === 0 ||
                    m.planName.toLowerCase().includes("trial");

                  let tone: MemberStatusTone = "active";
                  if (m.status === "expired") {
                    tone = "expired";
                  } else if (m.status === "frozen") {
                    tone = "frozen";
                  } else if (m.status === "cancelled") {
                    tone = "cancelled";
                  } else if (m.isUpcoming) {
                    tone = "upcoming";
                  } else if (isTrial) {
                    tone = "trial";
                  } else if (m.isExpiringSoon) {
                    tone = "expiring";
                  }

                  const expiryLabel =
                    m.status === "expired"
                      ? "Expired on"
                      : m.isUpcoming
                        ? "Starts on"
                        : isTrial
                          ? "Trial ends"
                          : "Expires";

                  const extraFacts: ExpandableMemberFact[] = [
                    {
                      label: "Validity",
                      value: `${formatDisplayDate(
                        m.startDate
                      )} – ${formatDisplayDate(m.endDate)}`,
                    },
                    {
                      label: "Recorded paid",
                      value: `₹${m.totalPaid.toLocaleString("en-IN")}`,
                    },
                  ];

                  if (m.isBalanceKnown === false || m.totalDue === null) {
                    extraFacts.push({
                      label: "Pending fees",
                      value: "Not recorded",
                      tone: "default",
                    });
                  }

                  if (canManageMembers) {
                    extraFacts.push({
                      label: "Membership",
                      value: (
                        <button
                          type="button"
                          onClick={() => handleOpenManagePlan(m)}
                          className="text-accent-foreground hover:underline font-semibold cursor-pointer"
                        >
                          Manage / Renew
                        </button>
                      ),
                    });
                  }

                  return (
                    <ExpandableMemberCard
                      key={m.id}
                      fullName={m.memberName}
                      status={tone}
                      planName={m.planName}
                      branchName={m.branchName}
                      showBranch={isMultiBranch}
                      phone={m.memberPhone}
                      expiryLabel={expiryLabel}
                      expiryValue={formatDisplayDate(m.isUpcoming ? m.startDate : m.endDate)}
                      expiryTone={
                        m.status === "expired"
                          ? "danger"
                          : m.isExpiringSoon
                          ? "warning"
                          : "default"
                      }
                      pendingBalance={
                        m.isBalanceKnown !== false &&
                        typeof m.totalDue === "number" &&
                        m.totalDue > 0
                          ? m.totalDue
                          : null
                      }
                      extraFacts={extraFacts}
                      profileHref={`/app/${gymId}/members/${m.memberId}`}
                    />
                  );
                })}
              </MemberCardGrid>
            )}

            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-1 text-xs text-muted-foreground">
                <span>
                  Showing {(safePage - 1) * itemsPerPage + 1}–
                  {Math.min(safePage * itemsPerPage, combinedRecords.length)} of{" "}
                  {combinedRecords.length}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                    className="p-1.5 rounded-lg border border-border bg-card text-foreground hover:bg-hover disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-2 font-semibold text-foreground tabular-nums">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() =>
                      setCurrentPage((p) => Math.min(totalPages, p + 1))
                    }
                    aria-label="Next page"
                    className="p-1.5 rounded-lg border border-border bg-card text-foreground hover:bg-hover disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* MODALS */}
      <AssignMembershipModal
        key={`${assignModalOpen}-${preselectedMemberId || "default"}`}
        gymId={gymId}
        members={membersList}
        plans={detailedPlans.map((p) => ({
          id: p.id,
          name: p.name,
          price: p.price,
          durationDays: p.durationDays,
          branchId: p.branchId,
          isActive: p.isActive,
        }))}
        initialMemberId={preselectedMemberId}
        isOpen={assignModalOpen}
        onClose={() => {
          setAssignModalOpen(false);
          setPreselectedMemberId(undefined);
        }}
        onSuccess={(result) => {
          setAssignModalOpen(false);
          setPreselectedMemberId(undefined);
          showMessage(
            "success",
            `Assigned "${result.planName}" to ${result.memberName}!`
          );
          startTransition(() => {
            router.refresh();
          });
        }}
      />

      <ManageMembershipModal
        gymId={gymId}
        membership={targetMembership}
        plans={plans}
        isOpen={manageModalOpen}
        onClose={() => {
          setManageModalOpen(false);
          setTargetMembership(null);
        }}
        onOpenAssignModal={(memberId) => {
          setPreselectedMemberId(memberId);
          setAssignModalOpen(true);
        }}
        onOpenRenewModal={(m) => {
          if (!canManageMembers) return;
          setRenewTargetMembership(m);
        }}
        onSuccess={(msg) => {
          showMessage("success", msg);
        }}
      />

      {canManageMembers && renewTargetMembership && (
        <RenewMembershipModal
          key={`renew-${renewTargetMembership.id}`}
          gymId={gymId}
          branchId={renewTargetMembership.branchId}
          memberId={renewTargetMembership.memberId}
          memberName={renewTargetMembership.memberName}
          memberPhone={renewTargetMembership.memberPhone}
          memberCode={renewTargetMembership.memberCode}
          currentPlanId={renewTargetMembership.planId}
          currentMembership={{
            planName: renewTargetMembership.planName,
            startDate: renewTargetMembership.startDate,
            endDate: renewTargetMembership.endDate,
            status: renewTargetMembership.status,
            daysRemaining: renewTargetMembership.daysRemaining,
          }}
          plans={
            detailedPlans.length > 0
              ? detailedPlans
                  .filter(
                    (p) =>
                      p.isActive &&
                      p.branchId === renewTargetMembership.branchId
                  )
                  .map((p) => ({
                    id: p.id,
                    name: p.name,
                    price: p.price,
                    durationDays: p.durationDays,
                  }))
              : plans
          }
          isOpen={true}
          onClose={() => setRenewTargetMembership(null)}
          onSuccess={(result) => {
            setRenewTargetMembership(null);
            showMessage(
              "success",
              `Renewed "${result.planName}" for ${renewTargetMembership.memberName}!`
            );
            startTransition(() => {
              router.refresh();
            });
          }}
        />
      )}

      <BulkAssignModal
        gymId={gymId}
        selectedMembers={unassignedMembers}
        plans={bulkPlans}
        isOpen={bulkAssignModalOpen}
        onClose={() => setBulkAssignModalOpen(false)}
        onSuccess={() => {
          setBulkAssignModalOpen(false);
          showMessage(
            "success",
            "Bulk plan assignment completed successfully!"
          );
          startTransition(() => {
            router.refresh();
          });
        }}
      />
    </div>
  );
}
