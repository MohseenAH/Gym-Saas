"use client";

import { useEffect, useMemo, useRef, useState, startTransition, type CSSProperties } from "react";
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
  Plus,
  Search,
  Tag,
  UserCheck,
  UserPlus,
  Users,
  X,
  XCircle,
} from "lucide-react";
import {
  ExpandableMemberCard,
  MemberCardGrid,
  type ExpandableMemberFact,
  type MemberStatusTone,
} from "@/components/ui/expandable-member-card";
import { formatDisplayDate, getInitials } from "@/lib/member-form-utils";
import { getTodayIST } from "@/lib/utils";
import { OFFERS_ENABLED } from "@/lib/navigation/app-nav";
import { validatePaymentsReturnTo } from "@/lib/navigation/payments-return-to";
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
  buildMemberAssignmentEligibilityMap,
} from "./assign-membership-modal";
import { RenewMembershipModal } from "@/components/members/renew-membership-modal";

export interface AssignableUnassignedMember {
  id: string;
  fullName: string;
  phone: string;
  branchId: string;
  branchName: string;
  createdAt?: string;
}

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
  gymName?: string;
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

function MembershipKpiTile({
  tone,
  label,
  value,
  badge,
  cue,
  icon: Icon,
  active = false,
  onClick,
}: {
  tone: SemanticTone;
  label: string;
  value: number;
  badge: string;
  cue: string;
  icon: typeof Layers;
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
      className={`group relative isolate overflow-hidden flex flex-col justify-between gap-2 min-w-0 w-full rounded-[14px] border p-2.5 sm:p-3.5 lg:px-4 lg:py-3.5 text-left shadow-[var(--shadow-card)] transition-all duration-150 ease-out motion-reduce:transition-none sm:hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)] active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
        active ? "ring-1 ring-inset ring-[var(--tone-solid)]" : ""
      }`}
    >
      {/* Top accent line */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-3.5 h-[2px] opacity-85"
        style={{
          background: "linear-gradient(90deg, var(--tone-solid), transparent 82%)",
        }}
      />
      {/* Subtle decorative corner ring */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -right-7 -bottom-10 w-24 h-24 rounded-full border opacity-[0.22] -z-10"
        style={{
          borderColor: "var(--tone-edge)",
          boxShadow: "0 0 0 12px color-mix(in srgb, var(--tone-edge) 18%, transparent)",
        }}
      />

      <div className="flex items-start justify-between gap-1.5 min-w-0">
        <span className="text-[12px] sm:text-[13px] font-semibold text-text-secondary leading-snug line-clamp-2 sm:truncate">
          {label}
        </span>
        <span
          className="hidden min-[360px]:inline-flex w-6 h-6 sm:w-[30px] sm:h-[30px] rounded-[7px] sm:rounded-[8px] border items-center justify-center shrink-0"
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

      <div className="text-[clamp(18px,5.2vw,22px)] sm:text-[24px] font-bold tracking-tight text-foreground leading-[1.12] tabular-nums [overflow-wrap:anywhere]">
        {value.toLocaleString("en-IN")}
      </div>

      <div className="flex items-center justify-between gap-1.5 min-w-0 flex-wrap">
        <span
          className="inline-flex items-center max-w-full rounded-full border px-1.5 sm:px-2 py-0.5 text-[11.5px] sm:text-[12px] font-semibold leading-tight truncate tabular-nums"
          style={{
            backgroundColor: "var(--tone-soft)",
            borderColor: "var(--tone-edge)",
            color: "var(--tone)",
          }}
        >
          {badge}
        </span>
        <span
          className="hidden sm:inline-flex items-center gap-0.5 text-[12px] font-semibold shrink-0 transition-transform duration-150 motion-reduce:transition-none group-hover:translate-x-0.5"
          style={{ color: "var(--tone)" }}
        >
          <span>{cue}</span>
          <ChevronRight className="w-3 h-3" aria-hidden="true" />
        </span>
      </div>
    </button>
  );
}

export function isMembershipEligibleForRenewalHandoff(
  membership: Pick<MembershipItem, "status" | "isUpcoming" | "isExpiringSoon">
): boolean {
  if (membership.status === "expired") return true;
  return (
    membership.status === "active" &&
    !membership.isUpcoming &&
    membership.isExpiringSoon
  );
}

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
  gymName,
  memberships,
  unassignedMembers = [],
  plans,
  detailedPlans = [],
  branches = [],
  membersList = [],
  canManagePlans = true,
  offers = [],
  canManageOffers = false,
  offersUnavailable = false,
  canManageMembers = true,
  selectedBranchId,
  branchName,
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
  const [createPlanModalOpen, setCreatePlanModalOpen] = useState(false);
  const [createOfferModalOpen, setCreateOfferModalOpen] = useState(false);
  const [targetMembership, setTargetMembership] =
    useState<MembershipItem | null>(null);
  const [renewTargetMembership, setRenewTargetMembership] =
    useState<MembershipItem | null>(null);
  const [preselectedMemberId, setPreselectedMemberId] = useState<
    string | undefined
  >(undefined);
  const consumedAutoOpenRef = useRef<string | null>(null);
  const pendingHandoffRef = useRef<{
    kind: "assign" | "renew";
    returnTo: string | null;
    succeeded: boolean;
  } | null>(null);
  const [notification, setNotification] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const requestedAction = searchParams.get("action");
  const requestedMemberId = searchParams.get("memberId");
  const requestedMembershipId = searchParams.get("membershipId");
  const requestedReturnToRaw = searchParams.get("returnTo");

  function stripHandoffQueryParams() {
    const cleaned = new URLSearchParams(searchParams.toString());
    cleaned.delete("action");
    cleaned.delete("memberId");
    cleaned.delete("membershipId");
    cleaned.delete("returnTo");
    const nextUrl = cleaned.toString()
      ? `/app/${gymId}/memberships?${cleaned.toString()}`
      : `/app/${gymId}/memberships`;
    router.replace(nextUrl);
  }

  useEffect(() => {
    if (requestedAction !== "assign" && requestedAction !== "renew") return;
    if (!requestedMemberId) return;

    const key = `${requestedAction}|${requestedMemberId}|${requestedMembershipId || ""}|${requestedReturnToRaw || ""}`;
    if (consumedAutoOpenRef.current === key) return;
    consumedAutoOpenRef.current = key;

    const safeReturn = validatePaymentsReturnTo(requestedReturnToRaw, gymId);

    if (!canManageMembers) {
      stripHandoffQueryParams();
      return;
    }

    if (requestedAction === "assign") {
      pendingHandoffRef.current = {
        kind: "assign",
        returnTo: safeReturn,
        succeeded: false,
      };
      queueMicrotask(() => {
        setPreselectedMemberId(requestedMemberId);
        setAssignModalOpen(true);
      });
      return;
    }

    // Renew handoff: verify exact contract exists in authorized branch scope and is eligible
    const matchedContract = requestedMembershipId
      ? memberships.find(
          (m) => m.id === requestedMembershipId && m.memberId === requestedMemberId
        ) || null
      : null;

    if (!matchedContract || !isMembershipEligibleForRenewalHandoff(matchedContract)) {
      stripHandoffQueryParams();
      queueMicrotask(() => {
        setNotification({
          type: "error",
          text: "This membership is not available for renewal in your current branch access.",
        });
      });
      setTimeout(() => setNotification(null), 5000);
      return;
    }

    pendingHandoffRef.current = {
      kind: "renew",
      returnTo: safeReturn,
      succeeded: false,
    };
    queueMicrotask(() => {
      setRenewTargetMembership(matchedContract);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    requestedAction,
    requestedMemberId,
    requestedMembershipId,
    requestedReturnToRaw,
    canManageMembers,
    memberships,
    gymId,
  ]);

  function finishHandoffFlow(opts: {
    kind: "assign" | "renew";
    succeeded: boolean;
    message?: string;
  }) {
    const activeHandoff =
      pendingHandoffRef.current?.kind === opts.kind
        ? pendingHandoffRef.current
        : null;
    if (activeHandoff) {
      activeHandoff.succeeded = opts.succeeded;
    }
    pendingHandoffRef.current = null;

    if (activeHandoff?.returnTo) {
      router.replace(activeHandoff.returnTo);
      if (opts.succeeded) {
        router.refresh();
      }
      return;
    }

    if (requestedAction === opts.kind) {
      stripHandoffQueryParams();
    }

    if (opts.succeeded && opts.message) {
      showMessage("success", opts.message);
      startTransition(() => {
        router.refresh();
      });
    }
  }

  function scheduleCancelHandoff(kind: "assign" | "renew") {
    const snapshot =
      pendingHandoffRef.current?.kind === kind ? pendingHandoffRef.current : null;
    if (!snapshot) return;
    // Assign/Renew modals invoke onClose() immediately before onSuccess() on success.
    // Defer cancel cleanup by one microtask so onSuccess() can mark succeeded = true.
    queueMicrotask(() => {
      if (snapshot.succeeded) return;
      if (pendingHandoffRef.current === snapshot) {
        finishHandoffFlow({ kind, succeeded: false });
      }
    });
  }

  const isMultiBranch = branches.length > 1;
  const scopeLabel =
    branchName || (isMultiBranch ? "All branches" : branches[0]?.name || "All branches");
  const headerSubtitle = gymName ? `${gymName} · ${scopeLabel}` : scopeLabel;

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

  const memberEligibilityById = useMemo(
    () => buildMemberAssignmentEligibilityMap(memberships),
    [memberships]
  );

  const selectedPlanObject = useMemo(
    () =>
      selectedPlanFilterId
        ? detailedPlans.find((p) => p.id === selectedPlanFilterId) || null
        : null,
    [selectedPlanFilterId, detailedPlans]
  );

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

  const expiringByPlan = useMemo(() => {
    const counts: Record<string, number> = {};
    memberships.forEach((m) => {
      if (m.planId && m.status === "active" && !m.isUpcoming && m.isExpiringSoon) {
        counts[m.planId] = (counts[m.planId] || 0) + 1;
      }
    });
    return counts;
  }, [memberships]);

  const popularityPlans = useMemo(() => {
    return [...visiblePlans].sort(
      (a, b) => b.activeSubscribersCount - a.activeSubscribersCount || a.name.localeCompare(b.name)
    );
  }, [visiblePlans]);

  const attentionItems = useMemo(() => {
    const items: Array<{
      key: MembershipFilterTab;
      label: string;
      subtitle: string;
      count: number;
      icon: typeof Clock;
      tone: SemanticTone;
    }> = [];

    if (stats.expiring > 0) {
      items.push({
        key: "expiring",
        label: "Expiring soon",
        subtitle: "Renew before membership ends",
        count: stats.expiring,
        icon: Clock,
        tone: "amber",
      });
    }
    if (unassignedMembers.length > 0) {
      items.push({
        key: "unassigned",
        label: "Awaiting a plan",
        subtitle: "Active members without a plan",
        count: unassignedMembers.length,
        icon: Users,
        tone: "orange",
      });
    }
    if (stats.trial > 0) {
      items.push({
        key: "trial",
        label: "Active trials",
        subtitle: "Follow up to convert to paid",
        count: stats.trial,
        icon: Clock,
        tone: "blue",
      });
    }
    if (stats.pendingPayment > 0) {
      items.push({
        key: "pending",
        label: "Pending dues",
        subtitle: "Members with unpaid balance",
        count: stats.pendingPayment,
        icon: AlertTriangle,
        tone: "red",
      });
    }
    if (stats.expired > 0) {
      items.push({
        key: "expired",
        label: "Expired plans",
        subtitle: "Ready for renewal outreach",
        count: stats.expired,
        icon: XCircle,
        tone: "red",
      });
    }

    return items;
  }, [stats, unassignedMembers.length]);

  const showExpiredKpi =
    stats.expired > 0 || (unassignedMembers.length === 0 && stats.trial === 0);
  const kpiCount =
    3 +
    (unassignedMembers.length > 0 ? 1 : 0) +
    (stats.trial > 0 ? 1 : 0) +
    (showExpiredKpi ? 1 : 0);
  const kpiGridClass =
    kpiCount === 4
      ? "grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3"
      : "grid grid-cols-2 md:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-2.5 sm:gap-3";

  const branchFilteredPlans = useMemo(() => {
    if (!selectedBranchId) return detailedPlans;
    return detailedPlans.filter((p) => p.branchId === selectedBranchId);
  }, [detailedPlans, selectedBranchId]);

  const hasAvailablePlansInScope = useMemo(
    () => branchFilteredPlans.some((p) => p.isActive),
    [branchFilteredPlans]
  );

  return (
    <div className="space-y-4 sm:space-y-5 text-foreground">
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

      {/* PAGE HEADER & SEGMENTED SWITCHER */}
      <div className="space-y-3.5">
        <div className="flex flex-wrap items-start sm:items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.025em] text-foreground leading-tight">
              Memberships
            </h1>
            <p className="text-[12.5px] sm:text-[13px] text-muted-foreground truncate">
              {headerSubtitle}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            {viewMode === "overview" && canManageMembers && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (availablePlansCount === 0 && canManagePlans) {
                      handleSwitchView("plans");
                      setCreatePlanModalOpen(true);
                      return;
                    }
                    setPreselectedMemberId(undefined);
                    setAssignModalOpen(true);
                  }}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-[var(--shadow-card)]"
                >
                  {availablePlansCount === 0 && canManagePlans ? (
                    <>
                      <Plus className="w-3.5 h-3.5 shrink-0" />
                      <span>Create plan</span>
                    </>
                  ) : (
                    <>
                      <UserPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>Assign plan</span>
                    </>
                  )}
                </button>
              </>
            )}

            {viewMode === "plans" && (
              <>
                {OFFERS_ENABLED && canManageOffers && !offersUnavailable && (
                  <button
                    type="button"
                    disabled={!hasAvailablePlansInScope}
                    title={
                      !hasAvailablePlansInScope
                        ? "Create an available plan first"
                        : undefined
                    }
                    onClick={() => setCreateOfferModalOpen(true)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Create offer</span>
                  </button>
                )}

                {canManagePlans && (
                  <button
                    type="button"
                    onClick={() => setCreatePlanModalOpen(true)}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-[var(--shadow-card)]"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Create plan</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        <nav
          role="tablist"
          aria-label="Membership sections"
          className="flex sm:inline-flex w-full sm:w-auto p-1 rounded-[var(--radius)] border border-border bg-muted gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "overview"}
            onClick={() => handleSwitchView("overview")}
            className={`flex-1 sm:flex-none min-h-[38px] px-2 sm:px-4 py-1.5 rounded-[7px] text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              viewMode === "overview"
                ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
                : "text-muted-foreground border border-transparent hover:text-foreground"
            }`}
          >
            <BarChart3
              className={`w-3.5 h-3.5 shrink-0 ${
                viewMode === "overview" ? "text-primary" : ""
              }`}
            />
            <span>Overview</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "plans"}
            onClick={() => handleSwitchView("plans")}
            className={`flex-1 sm:flex-none min-h-[38px] px-2 sm:px-4 py-1.5 rounded-[7px] text-xs font-semibold inline-flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
              viewMode === "plans"
                ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
                : "text-muted-foreground border border-transparent hover:text-foreground"
            }`}
          >
            <Tag
              className={`w-3.5 h-3.5 shrink-0 ${
                viewMode === "plans" ? "text-primary" : ""
              }`}
            />
            <span>{OFFERS_ENABLED ? "Plans & offers" : "Plans"}</span>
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
          offers={OFFERS_ENABLED ? offers : []}
          canManageOffers={OFFERS_ENABLED && canManageOffers}
          offersUnavailable={OFFERS_ENABLED ? offersUnavailable : false}
          expiringByPlan={expiringByPlan}
          hideHeaderActions
          externalCreatePlanOpen={createPlanModalOpen}
          onExternalCreatePlanClose={() => setCreatePlanModalOpen(false)}
          externalCreateOfferOpen={createOfferModalOpen}
          onExternalCreateOfferClose={() => setCreateOfferModalOpen(false)}
        />
      )}

      {/* TAB 1: OVERVIEW */}
      {viewMode === "overview" && (
        <div className="space-y-4 sm:space-y-5">
          {/* KPI Row (4-up desktop / 2x2 mobile, matching Dashboard visual system) */}
          <section aria-label="Membership overview metrics" className={kpiGridClass}>
            <MembershipKpiTile
              tone="green"
              label="Active"
              value={stats.active}
              badge={stats.active > 0 ? "Valid plans" : "No active yet"}
              cue="Filter"
              icon={CheckCircle2}
              active={filterTab === "active"}
              onClick={() => handleKpiFilterToggle("active")}
            />
            <MembershipKpiTile
              tone="amber"
              label="Expiring soon"
              value={stats.expiring}
              badge={stats.expiring > 0 ? "Needs renewal" : "None due"}
              cue="Follow up"
              icon={Clock}
              active={filterTab === "expiring"}
              onClick={() => handleKpiFilterToggle("expiring")}
            />
            {unassignedMembers.length > 0 && (
              <MembershipKpiTile
                tone="orange"
                label="Unassigned"
                value={unassignedMembers.length}
                badge="Awaiting plan"
                cue="Assign"
                icon={UserCheck}
                active={filterTab === "unassigned"}
                onClick={() => handleKpiFilterToggle("unassigned")}
              />
            )}
            {stats.trial > 0 && (
              <MembershipKpiTile
                tone="blue"
                label="Trial"
                value={stats.trial}
                badge="Active trials"
                cue="View"
                icon={Clock}
                active={filterTab === "trial"}
                onClick={() => handleKpiFilterToggle("trial")}
              />
            )}
            {showExpiredKpi && (
              <MembershipKpiTile
                tone="red"
                label="Expired"
                value={stats.expired}
                badge={stats.expired > 0 ? "Past expiry" : "None expired"}
                cue="Review"
                icon={XCircle}
                active={filterTab === "expired"}
                onClick={() => handleKpiFilterToggle("expired")}
              />
            )}
            <MembershipKpiTile
              tone="purple"
              label="Active plans"
              value={availablePlansCount}
              badge={
                availablePlansCount > 0
                  ? `${visiblePlans.length} in view`
                  : "No plans yet"
              }
              cue="Manage"
              icon={Layers}
              onClick={() => handleSwitchView("plans")}
            />
          </section>

          {/* 2-Column Split: Plan popularity (7fr) | Requires attention (5fr) — ALWAYS visible */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-stretch">
            {/* Plan popularity */}
            <section
              aria-label="Plan popularity"
              className="lg:col-span-7 min-w-0 rounded-[14px] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col justify-between gap-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground truncate">
                  Plan popularity
                </h2>
                <span className="text-[12.5px] text-muted-foreground tabular-nums shrink-0">
                  {totalPlanSubscribers} active{" "}
                  {totalPlanSubscribers === 1 ? "member" : "members"}
                </span>
              </div>

              {visiblePlans.length === 0 ? (
                <div className="space-y-3 flex-1 flex flex-col justify-center">
                  <div
                    aria-hidden="true"
                    className="h-[14px] w-full rounded-[7px] bg-muted border border-border/70"
                  />
                  <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-[13.5px] font-semibold text-foreground">
                        No membership plans yet
                      </p>
                      <p className="text-[12.5px] text-muted-foreground">
                        Distribution will appear once you create plans and assign members.
                      </p>
                    </div>
                    {canManagePlans && (
                      <button
                        type="button"
                        onClick={() => {
                          handleSwitchView("plans");
                          setCreatePlanModalOpen(true);
                        }}
                        className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-primary hover:underline cursor-pointer shrink-0 self-start sm:self-center"
                      >
                        <span>Create first plan</span>
                        <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3 flex-1 flex flex-col justify-between">
                  {/* Proportional horizontal segmented track */}
                  <div
                    className="flex h-[14px] w-full gap-1 rounded-[7px] bg-muted p-[2px] border border-border/70 overflow-hidden"
                    role="img"
                    aria-label={
                      popularityPlans
                        .map((p) => `${p.name}: ${p.activeSubscribersCount} active`)
                        .join(", ") || "No active subscribers"
                    }
                  >
                    {totalPlanSubscribers > 0 &&
                      popularityPlans
                        .filter((p) => p.activeSubscribersCount > 0)
                        .map((plan) => {
                          const originalIdx = visiblePlans.findIndex(
                            (vp) => vp.id === plan.id
                          );
                          const color =
                            CHART_COLOR_VARS[
                              Math.max(0, originalIdx) % CHART_COLOR_VARS.length
                            ];
                          return (
                            <div
                              key={plan.id}
                              style={{
                                flexGrow: plan.activeSubscribersCount,
                                flexBasis: 0,
                                backgroundColor: color,
                              }}
                              title={`${plan.name}: ${plan.activeSubscribersCount}`}
                              className="h-full rounded-[5px] transition-opacity hover:opacity-85 min-w-[6px]"
                            />
                          );
                        })}
                  </div>

                  {totalPlanSubscribers === 0 && (
                    <p className="text-[12.5px] text-muted-foreground">
                      No active subscribers yet. Assign a plan to start tracking share.
                    </p>
                  )}

                  {/* Legend rows */}
                  <div className="divide-y divide-divider">
                    {popularityPlans.map((plan) => {
                      const originalIdx = visiblePlans.findIndex(
                        (vp) => vp.id === plan.id
                      );
                      const swatchColor =
                        CHART_COLOR_VARS[
                          Math.max(0, originalIdx) % CHART_COLOR_VARS.length
                        ];
                      const pct =
                        totalPlanSubscribers > 0
                          ? (plan.activeSubscribersCount / totalPlanSubscribers) * 100
                          : 0;
                      const isSelected = selectedPlanFilterId === plan.id;

                      return (
                        <button
                          key={plan.id}
                          type="button"
                          onClick={() => handleViewPlanMembers(plan.id)}
                          aria-pressed={isSelected}
                          className={`w-full py-2.5 first:pt-1 last:pb-0 flex items-center justify-between gap-3 text-left text-[12.5px] transition-colors cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            isSelected
                              ? "bg-hover/80 px-2 -mx-2"
                              : "hover:bg-hover/50 px-1.5 -mx-1.5"
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-[3px] shrink-0"
                              style={{ backgroundColor: swatchColor }}
                              aria-hidden="true"
                            />
                            <span className="font-semibold text-foreground truncate">
                              {plan.name}
                            </span>
                            {!plan.isActive && (
                              <span className="px-1.5 py-0.5 rounded text-[11px] font-semibold bg-muted text-muted-foreground border border-border shrink-0">
                                Archived
                              </span>
                            )}
                          </span>

                          <span className="flex items-center gap-2.5 shrink-0 tabular-nums">
                            <span className="text-muted-foreground hidden sm:inline">
                              {plan.activeSubscribersCount}{" "}
                              {plan.activeSubscribersCount === 1 ? "member" : "members"}
                            </span>
                            <span className="text-muted-foreground sm:hidden">
                              {plan.activeSubscribersCount}
                            </span>
                            <span className="font-bold text-foreground w-12 text-right">
                              {pct.toFixed(1)}%
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Requires attention (Dashboard-matching tinted action rows / compact empty state) */}
            <section
              aria-label="Requires attention"
              className="lg:col-span-5 min-w-0 rounded-[14px] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col gap-2.5"
            >
              <div className="flex items-center justify-between gap-2 mb-0.5">
                <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground truncate">
                  Requires attention
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    visiblePlans.length === 0
                      ? handleSwitchView("plans")
                      : recordsSectionRef.current?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        })
                  }
                  className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-primary hover:underline cursor-pointer shrink-0"
                >
                  <span>{visiblePlans.length === 0 ? "Plans & offers" : "View records"}</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              {attentionItems.length === 0 ? (
                <div className="flex-1 rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-5 flex flex-col items-center justify-center text-center gap-1.5">
                  <span className="w-9 h-9 rounded-full bg-success-bg text-success-foreground border border-success-border inline-flex items-center justify-center">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <p className="text-[14px] font-semibold text-foreground">
                    All caught up
                  </p>
                  <p className="text-[12.5px] text-muted-foreground max-w-[260px]">
                    No expiring plans, unassigned members, or pending dues.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2 flex-1">
                  {attentionItems.map((item) => {
                    const Icon = item.icon;
                    const isSelected = filterTab === item.key;

                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => handleKpiFilterToggle(item.key)}
                        aria-pressed={isSelected}
                        style={{
                          ...TONE_VARS[item.tone],
                          background:
                            "linear-gradient(125deg, var(--tone-bg) 0%, var(--card) 100%)",
                          borderColor: isSelected
                            ? "var(--tone-solid)"
                            : "var(--tone-edge)",
                        }}
                        className="group flex items-center gap-2.5 min-h-[52px] w-full px-3 py-2 rounded-[10px] border text-left transition-all duration-150 motion-reduce:transition-none hover:translate-x-[1px] hover:shadow-[var(--shadow-card)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span
                          className="w-8 h-8 rounded-[8px] border inline-flex items-center justify-center shrink-0"
                          style={{
                            backgroundColor: "var(--tone-soft)",
                            borderColor: "var(--tone-edge)",
                            color: "var(--tone)",
                          }}
                          aria-hidden="true"
                        >
                          <Icon className="w-4 h-4" />
                        </span>

                        <div className="min-w-0 flex-1">
                          <p className="text-[13.5px] font-semibold text-foreground leading-snug truncate">
                            {item.label}
                          </p>
                          <p className="text-[12px] text-text-secondary leading-snug truncate">
                            {item.subtitle}
                          </p>
                        </div>

                        <span
                          className="text-[17px] font-bold tabular-nums shrink-0 pl-1"
                          style={{ color: "var(--tone)" }}
                        >
                          {item.count}
                        </span>
                        <ChevronRight
                          className="w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-150 motion-reduce:transition-none group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Unassigned members quick-assign queue (when present) */}
          {unassignedMembers.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground">
                  Unassigned members{" "}
                  <span className="text-muted-foreground font-semibold tabular-nums">
                    · {unassignedMembers.length}
                  </span>
                </h2>

                <button
                  type="button"
                  onClick={() => handleKpiFilterToggle("unassigned")}
                  className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-primary hover:underline cursor-pointer shrink-0"
                >
                  <span>View all</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {unassignedMembers.slice(0, 3).map((member) => (
                  <div
                    key={member.id}
                    className="rounded-[14px] border border-border bg-card p-3.5 shadow-[var(--shadow-card)] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-9 h-9 rounded-[10px] bg-info-bg text-info-foreground border border-info-border text-xs font-bold flex items-center justify-center shrink-0"
                        aria-hidden="true"
                      >
                        {getInitials(member.fullName)}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-semibold text-foreground truncate">
                          {member.fullName}
                        </p>
                        <p className="text-[12px] text-muted-foreground truncate">
                          {isMultiBranch && member.branchName
                            ? member.branchName
                            : member.phone || "Needs a plan"}
                        </p>
                      </div>
                    </div>

                    {canManageMembers && (
                      <button
                        type="button"
                        onClick={() => {
                          if (availablePlansCount === 0 && canManagePlans) {
                            handleSwitchView("plans");
                            setCreatePlanModalOpen(true);
                            return;
                          }
                          setPreselectedMemberId(member.id);
                          setAssignModalOpen(true);
                        }}
                        className="min-h-[34px] px-3 rounded-lg border border-warning-border bg-warning-bg text-warning-foreground text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer shrink-0"
                      >
                        {availablePlansCount === 0 && canManagePlans
                          ? "Add plan"
                          : "Assign"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Plan performance list — ALWAYS visible */}
          <section aria-label="Plan performance" className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground">
                Plan performance
              </h2>
              <span className="text-[12.5px] text-muted-foreground truncate">
                {scopeLabel}
              </span>
            </div>

            {visiblePlans.length === 0 ? (
              <div className="rounded-[14px] border border-border bg-card p-3 sm:p-4 shadow-[var(--shadow-card)]">
                <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-9 h-9 rounded-[10px] border border-border bg-card text-muted-foreground inline-flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      <Layers className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-foreground">
                        No plans configured for {scopeLabel}
                      </p>
                      <p className="text-[12.5px] text-muted-foreground">
                        Add Monthly, Quarterly, or Annual plans to compare active members, expiries, and pricing.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSwitchView("plans")}
                    className="inline-flex items-center gap-0.5 text-[12.5px] font-semibold text-primary hover:underline cursor-pointer shrink-0 self-start sm:self-center"
                  >
                    <span>{OFFERS_ENABLED ? "Plans & offers" : "Plans"}</span>
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-[14px] border border-border bg-card px-4 py-1 shadow-[var(--shadow-card)] divide-y divide-divider">
                {popularityPlans.map((plan) => {
                  const originalIdx = visiblePlans.findIndex(
                    (vp) => vp.id === plan.id
                  );
                  const iconColor =
                    CHART_COLOR_VARS[
                      Math.max(0, originalIdx) % CHART_COLOR_VARS.length
                    ];
                  const expiringCount = expiringByPlan[plan.id] || 0;
                  const isSelectedPlan = selectedPlanFilterId === plan.id;

                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => handleViewPlanMembers(plan.id)}
                      aria-pressed={isSelectedPlan}
                      className={`w-full py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        isSelectedPlan
                          ? "bg-hover/80 px-2 -mx-2"
                          : "hover:bg-hover/50 px-1 -mx-1"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-9 h-9 rounded-[10px] border flex items-center justify-center shrink-0"
                          style={{
                            color: iconColor,
                            backgroundColor: `color-mix(in srgb, ${iconColor} 12%, var(--card))`,
                            borderColor: `color-mix(in srgb, ${iconColor} 28%, var(--border))`,
                          }}
                          aria-hidden="true"
                        >
                          <Layers className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[13.5px] font-bold text-foreground truncate">
                              {plan.name}
                            </span>
                            {!plan.isActive && (
                              <span className="px-1.5 py-0.5 rounded-[5px] text-[11px] font-semibold bg-muted text-muted-foreground border border-border shrink-0">
                                Archived
                              </span>
                            )}
                          </div>
                          <p className="text-[12px] text-muted-foreground truncate tabular-nums">
                            {plan.durationDays} days · {plan.activeSubscribersCount}{" "}
                            active
                            {expiringCount > 0 ? (
                              <span className="sm:hidden text-warning-foreground font-semibold">
                                {" "}
                                · {expiringCount} expiring
                              </span>
                            ) : null}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 sm:gap-4 shrink-0">
                        {expiringCount > 0 ? (
                          <span className="hidden sm:inline text-[12.5px] font-medium text-warning-foreground tabular-nums whitespace-nowrap">
                            {expiringCount} expiring
                          </span>
                        ) : (
                          <span className="hidden sm:inline text-[12.5px] text-muted-foreground tabular-nums whitespace-nowrap">
                            0 expiring
                          </span>
                        )}
                        <span className="text-[14px] font-bold text-foreground tabular-nums whitespace-nowrap">
                          ₹{plan.price.toLocaleString("en-IN")}
                        </span>
                        <ChevronRight
                          className={`w-4 h-4 shrink-0 transition-transform ${
                            isSelectedPlan
                              ? "text-primary translate-x-0.5"
                              : "text-muted-foreground"
                          }`}
                          aria-hidden="true"
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Compact Active Offers indicator (only when live offers exist or load failed) */}
          {(offersUnavailable || liveOffers.length > 0) && (
            <section className="rounded-[14px] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[14.5px] font-bold tracking-[-0.015em] text-foreground">
                  Active offers
                </h2>
                <button
                  type="button"
                  onClick={() => handleSwitchView("plans")}
                  className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-primary hover:underline cursor-pointer shrink-0"
                >
                  <span>
                    {offersUnavailable
                      ? "Manage offers"
                      : `${liveOffers.length} running`}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>

              {offersUnavailable ? (
                <p
                  role="alert"
                  className="text-xs font-semibold text-destructive-foreground"
                >
                  Unable to load shared offers.
                </p>
              ) : (
                <div className="divide-y divide-divider">
                  {liveOffers.slice(0, 3).map((offer) => (
                    <div
                      key={offer.id}
                      className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0">
                          <Tag className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold text-foreground truncate">
                            {offer.title}
                          </p>
                          <p className="text-[12px] text-muted-foreground truncate">
                            {offer.applicablePlanNames?.length
                              ? offer.applicablePlanNames.join(", ")
                              : "All plans"}
                            {offer.validUntil
                              ? ` · Ends ${formatDisplayDate(offer.validUntil)}`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <span className="text-[13px] font-bold text-success-foreground tabular-nums shrink-0">
                        {offer.discountType === "percentage"
                          ? `${offer.discountValue}% off`
                          : `₹${offer.discountValue.toLocaleString("en-IN")} off`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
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
                <div className="w-[185px] shrink-0">
                  <select
                    value={filterTab}
                    onChange={(e) => {
                      setFilterTab(e.target.value as MembershipFilterTab);
                      setCurrentPage(1);
                    }}
                    aria-label="Filter membership status"
                    className="w-full h-[40px] px-3 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                  >
                    <option value="all" className="bg-popover text-popover-foreground">
                      All records ({stats.total + unassignedMembers.length})
                    </option>
                    <option value="active" className="bg-popover text-popover-foreground">
                      Active ({stats.active})
                    </option>
                    <option value="expiring" className="bg-popover text-popover-foreground">
                      Expiring ({stats.expiring})
                    </option>
                    <option value="expired" className="bg-popover text-popover-foreground">
                      Expired ({stats.expired})
                    </option>
                    {stats.trial > 0 && (
                      <option value="trial" className="bg-popover text-popover-foreground">
                        Trial ({stats.trial})
                      </option>
                    )}
                    {unassignedMembers.length > 0 && (
                      <option value="unassigned" className="bg-popover text-popover-foreground">
                        Unassigned ({unassignedMembers.length})
                      </option>
                    )}
                    {stats.pendingPayment > 0 && (
                      <option value="pending" className="bg-popover text-popover-foreground">
                        Payment pending ({stats.pendingPayment})
                      </option>
                    )}
                  </select>
                </div>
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
              <div className="rounded-[14px] border border-border bg-card p-3 sm:p-4 shadow-[var(--shadow-card)]">
                <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-center sm:text-left">
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-[13.5px] font-semibold text-foreground">
                      {stats.total + unassignedMembers.length === 0
                        ? "No membership records yet"
                        : "No membership records match your filters"}
                    </p>
                    <p className="text-[12.5px] text-muted-foreground">
                      {stats.total + unassignedMembers.length === 0
                        ? "Assign a plan to a member to view contracts and renewal status here."
                        : "Try clearing your search or selecting a different status filter."}
                    </p>
                  </div>
                  {(selectedPlanObject || filterTab !== "all" || searchTerm.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchTerm("");
                        setFilterTab("all");
                        setSelectedPlanFilterId(null);
                        setCurrentPage(1);
                      }}
                      className="text-[12.5px] font-semibold text-primary hover:underline cursor-pointer shrink-0 self-center"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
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
        eligibilityByMemberId={memberEligibilityById}
        isOpen={assignModalOpen}
        onClose={() => {
          setAssignModalOpen(false);
          setPreselectedMemberId(undefined);
          scheduleCancelHandoff("assign");
        }}
        onSuccess={(result) => {
          finishHandoffFlow({
            kind: "assign",
            succeeded: true,
            message: `Assigned "${result.planName}" to ${result.memberName}!`,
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
          onClose={() => {
            setRenewTargetMembership(null);
            scheduleCancelHandoff("renew");
          }}
          onSuccess={(result) => {
            const targetName = renewTargetMembership.memberName;
            setRenewTargetMembership(null);
            finishHandoffFlow({
              kind: "renew",
              succeeded: true,
              message: `Renewed "${result.planName}" for ${targetName}!`,
            });
          }}
        />
      )}
    </div>
  );
}
