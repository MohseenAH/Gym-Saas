"use client";

import {
  useState,
  useMemo,
  useRef,
  useSyncExternalStore,
  startTransition,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Edit2,
  Eye,
  FileEdit,
  History,
  Hourglass,
  Loader2,
  MessageSquareText,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Target,
  Upload,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { KpiCard, KpiGrid } from "@/components/ui/kpi-card";
import { WhatsAppIcon } from "@/components/ui/brand-icons";
import { ResponsiveMemberDialog } from "@/components/members/member-form-primitives";
import {
  RenewMembershipModal,
  MembershipPlanOption,
} from "@/components/members/renew-membership-modal";
import { RecordPaymentModal } from "@/components/payments/record-payment-modal";
import {
  archiveFollowUpScriptAction,
  importLocalFollowUpsAction,
  recordFollowUpActivityAction,
  saveFollowUpScriptAction,
} from "@/lib/actions/follow-ups";
import {
  DEFAULT_FOLLOW_UP_SCRIPTS,
  interpolateFollowUpScript,
  SCRIPT_CATEGORY_LABELS,
  SUPPORTED_SCRIPT_VARIABLES,
  validateScriptTemplate,
  type FollowUpScriptCategory,
  type FollowUpScriptItem,
} from "@/lib/follow-ups/scripts";
import { formatDisplayDate } from "@/lib/member-form-utils";

export interface FollowUpStateRecord {
  memberId: string;
  status: string;
  lastChannel?: string | null;
  lastOutcome?: string | null;
  lastNote?: string | null;
  nextFollowUpDate?: string | null;
  promiseDate?: string | null;
  promiseAmount?: number | null;
  lastActivityAt?: string | null;
}

export interface FollowUpActivityRecord {
  id: string;
  memberId: string;
  memberName: string;
  branchId: string;
  eventType: "initiated" | "outcome_logged";
  channel: string;
  outcome: string;
  note?: string | null;
  nextFollowUpDate?: string | null;
  promiseDate?: string | null;
  promiseAmount?: number | null;
  recordedByName: string;
  createdAt: string;
}

export interface FollowUpMember {
  id: string;
  memberId: string;
  membershipId: string;
  code: string;
  fullName: string;
  phone: string;
  email?: string | null;
  branchId: string;
  branchName: string;
  planId: string;
  planName: string;
  planPrice: number;
  totalPaid: number;
  dueAmount: number;
  isBalanceKnown?: boolean;
  endDate: string;
  formattedEndDate: string;
  startDate: string;
  formattedStartDate: string;
  daysDiff: number;
  daysOverdue: number;
  isExpiring: boolean;
  isPending: boolean;
  isOverdue: boolean;
  isTrialEnding: boolean;
  isTrial: boolean;
  membershipStatus: string;
  followUpState?: FollowUpStateRecord | null;
}

interface MemberForPayment {
  id: string;
  fullName: string;
  phone: string;
  branchId: string;
}

interface BranchOption {
  id: string;
  name: string;
}

interface FollowUpPlanOption extends MembershipPlanOption {
  branchId?: string | null;
}

type MainSectionTab = "queue" | "logs" | "scripts";
type CategoryTab =
  | "all"
  | "expiring"
  | "pending"
  | "overdue"
  | "trial_ending"
  | "promised";
type SortOption = "urgency" | "balance" | "name";
type LogChannel = "Call" | "WhatsApp" | "Desk" | "Promise";

interface LocalFollowUpLog {
  id: string;
  memberId: string;
  memberName: string;
  channel: LogChannel;
  outcome: string;
  note?: string;
  date: string;
}

interface FollowUpsClientProps {
  gymId: string;
  gymName: string;
  todayStr: string;
  members: FollowUpMember[];
  allMembersForPayment: MemberForPayment[];
  plans: FollowUpPlanOption[];
  branches: BranchOption[];
  initialBranchId?: string;
  canSelectAllBranches?: boolean;
  canRecordPayments: boolean;
  canManageMembers: boolean;
  canViewFinancials?: boolean;
  balancesUnavailable?: boolean;
  canCustomizeScripts?: boolean;
  dbPersistenceReady?: boolean;
  initialActivities?: FollowUpActivityRecord[];
  initialCustomScripts?: FollowUpScriptItem[];
  initialSection?: MainSectionTab;
}

const EMPTY_STATUSES_JSON = "{}";
const EMPTY_LOGS_JSON = "[]";
const EMPTY_SCRIPTS_JSON = "{}";

let storageListeners: Array<() => void> = [];
function subscribeStorage(listener: () => void) {
  storageListeners.push(listener);
  if (typeof window !== "undefined") {
    window.addEventListener("storage", listener);
  }
  return () => {
    storageListeners = storageListeners.filter((l) => l !== listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", listener);
    }
  };
}

function emitStorageChange() {
  storageListeners.forEach((l) => l());
}

function getAllStatusesSnapshot(): string {
  if (typeof window === "undefined") return EMPTY_STATUSES_JSON;
  try {
    return (
      localStorage.getItem("gymapra_followup_status_map") || EMPTY_STATUSES_JSON
    );
  } catch {
    return EMPTY_STATUSES_JSON;
  }
}

function getLogsSnapshot(gymId: string): string {
  if (typeof window === "undefined") return EMPTY_LOGS_JSON;
  try {
    return (
      localStorage.getItem(`gymapra_followup_logs_${gymId}`) || EMPTY_LOGS_JSON
    );
  } catch {
    return EMPTY_LOGS_JSON;
  }
}

function getScriptsSnapshot(): string {
  if (typeof window === "undefined") return EMPTY_SCRIPTS_JSON;
  try {
    return (
      localStorage.getItem("gymapra_followup_scripts") || EMPTY_SCRIPTS_JSON
    );
  } catch {
    return EMPTY_SCRIPTS_JSON;
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatActivityTimestamp(iso: string): string {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return formatDisplayDate(iso);
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    return dt.toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function normalizeChannelLabel(channel: string): LogChannel {
  const lower = channel.toLowerCase();
  if (lower === "whatsapp") return "WhatsApp";
  if (lower === "promise") return "Promise";
  if (lower === "desk") return "Desk";
  return "Call";
}

function toActionChannel(
  channel: LogChannel
): "call" | "whatsapp" | "desk" | "promise" {
  if (channel === "WhatsApp") return "whatsapp";
  if (channel === "Promise") return "promise";
  if (channel === "Desk") return "desk";
  return "call";
}

function generateIdemKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function FollowUpsClient({
  gymId,
  gymName,
  todayStr,
  members,
  allMembersForPayment,
  plans,
  branches,
  initialBranchId = "all",
  canSelectAllBranches = true,
  canRecordPayments,
  canManageMembers,
  canViewFinancials = canRecordPayments,
  balancesUnavailable = false,
  canCustomizeScripts = canManageMembers,
  dbPersistenceReady = false,
  initialActivities = [],
  initialCustomScripts = [],
  initialSection = "queue",
}: FollowUpsClientProps) {
  const router = useRouter();
  const isMultiBranch = branches.length > 1;
  const resolvedDefaultBranch = canSelectAllBranches
    ? initialBranchId
    : initialBranchId !== "all"
    ? initialBranchId
    : branches[0]?.id || "all";

  // Legacy browser-local fallback store (used only pre-migration or as one-time import source)
  const statusesJson = useSyncExternalStore(
    subscribeStorage,
    getAllStatusesSnapshot,
    () => EMPTY_STATUSES_JSON
  );
  const logsJson = useSyncExternalStore(
    subscribeStorage,
    () => getLogsSnapshot(gymId),
    () => EMPTY_LOGS_JSON
  );
  const scriptsJson = useSyncExternalStore(
    subscribeStorage,
    getScriptsSnapshot,
    () => EMPTY_SCRIPTS_JSON
  );

  const followUpStatuses: Record<string, string> = useMemo(() => {
    try {
      return JSON.parse(statusesJson) || {};
    } catch {
      return {};
    }
  }, [statusesJson]);

  const localLogs: LocalFollowUpLog[] = useMemo(() => {
    try {
      const parsed = JSON.parse(logsJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }, [logsJson]);

  const localSavedScripts: Record<string, Partial<FollowUpScriptItem>> =
    useMemo(() => {
      try {
        return JSON.parse(scriptsJson) || {};
      } catch {
        return {};
      }
    }, [scriptsJson]);

  // Top-level section tabs
  const [sectionTab, setSectionTab] = useState<MainSectionTab>(initialSection);

  // Queue filters & expansion
  const [activeTab, setActiveTab] = useState<CategoryTab>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("urgency");
  const [selectedBranchId, setSelectedBranchId] = useState<string>(
    resolvedDefaultBranch
  );
  const [selectedPlanId, setSelectedPlanId] = useState<string>("all");
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);

  // Runtime notice / local migration state
  const [actionBanner, setActionBanner] = useState<string | null>(null);
  const [localMigrationLoading, setLocalMigrationLoading] = useState(false);

  // Optimistic activity / state overlays during transition
  const [optimisticActivities, setOptimisticActivities] = useState<
    FollowUpActivityRecord[]
  >([]);
  const [optimisticStates, setOptimisticStates] = useState<
    Record<string, FollowUpStateRecord>
  >({});

  // Activity logs filters
  const [logSearch, setLogSearch] = useState("");
  const [logChannelFilter, setLogChannelFilter] = useState<"all" | LogChannel>(
    "all"
  );
  const [logMemberFilterId, setLogMemberFilterId] = useState<string | null>(
    null
  );

  // Scripts filters & edit/create/preview modals
  const [scriptSearch, setScriptSearch] = useState("");
  const [scriptCategoryFilter, setScriptCategoryFilter] = useState<
    "all" | FollowUpScriptCategory
  >("all");
  const [scriptModalMode, setScriptModalMode] = useState<
    "closed" | "edit" | "create"
  >("closed");
  const [editingScript, setEditingScript] = useState<FollowUpScriptItem | null>(
    null
  );
  const [draftTitle, setDraftTitle] = useState("");
  const [draftCategory, setDraftCategory] =
    useState<FollowUpScriptCategory>("general");
  const [draftTemplate, setDraftTemplate] = useState("");
  const [scriptSaving, setScriptSaving] = useState(false);
  const [scriptError, setScriptError] = useState<string | null>(null);
  const [previewScriptKey, setPreviewScriptKey] = useState<string | null>(null);
  const [customScriptsOverlay, setCustomScriptsOverlay] = useState<
    FollowUpScriptItem[] | null
  >(null);

  // Log outcome / promise dialog
  const [logModalMember, setLogModalMember] = useState<FollowUpMember | null>(
    null
  );
  const [logChannel, setLogChannel] = useState<LogChannel>("Call");
  const [logOutcome, setLogOutcome] = useState("Spoke to member");
  const [nextFollowUpDateInput, setNextFollowUpDateInput] = useState("");
  const [promiseDateInput, setPromiseDateInput] = useState(todayStr);
  const [promiseAmountInput, setPromiseAmountInput] = useState("");
  const [logNote, setLogNote] = useState("");
  const [logSubmitting, setLogSubmitting] = useState(false);
  const [logError, setLogError] = useState<string | null>(null);
  const logIdemKeyRef = useRef<string | null>(null);
  const logIdemDraftRef = useRef<string | null>(null);

  // Reused Renew & Record Payment modals
  const [renewMember, setRenewMember] = useState<FollowUpMember | null>(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentTargetMember, setPaymentTargetMember] =
    useState<FollowUpMember | null>(null);

  // Build active script list merging defaults + DB custom scripts (or legacy local scripts pre-migration)
  const scriptsList: FollowUpScriptItem[] = useMemo(() => {
    const map = new Map<string, FollowUpScriptItem>();
    Object.values(DEFAULT_FOLLOW_UP_SCRIPTS).forEach((s) => {
      map.set(s.key, s);
    });

    if (!dbPersistenceReady) {
      Object.entries(localSavedScripts).forEach(([key, saved]) => {
        if (!saved || !saved.template) return;
        const base = map.get(key);
        const category = (saved.category ||
          base?.category ||
          "general") as FollowUpScriptCategory;
        map.set(key, {
          key,
          title: saved.title || base?.title || "Custom script",
          category,
          categoryLabel: SCRIPT_CATEGORY_LABELS[category] || "General",
          template: saved.template,
          isDefault: Boolean(base),
          isActive: true,
        });
      });
    } else {
      const activeCustom = customScriptsOverlay ?? initialCustomScripts;
      activeCustom
        .filter((s) => s.isActive)
        .forEach((s) => {
          map.set(s.key, s);
        });
    }

    return Array.from(map.values());
  }, [
    dbPersistenceReady,
    localSavedScripts,
    customScriptsOverlay,
    initialCustomScripts,
  ]);

  const scriptsByKey = useMemo(() => {
    const rec: Record<string, FollowUpScriptItem> = {};
    scriptsList.forEach((s) => {
      rec[s.key] = s;
    });
    return rec;
  }, [scriptsList]);

  const knownGymMemberIdSet = useMemo(() => {
    const ids = new Set<string>();
    members.forEach((m) => ids.add(m.id));
    allMembersForPayment.forEach((m) => ids.add(m.id));
    return ids;
  }, [members, allMembersForPayment]);

  const activeDbMigrationNeeded = useMemo(() => {
    if (!dbPersistenceReady || !canManageMembers) return false;
    const validLocalLogs = localLogs.filter((l) => Boolean(l.memberId));
    const hasLocalStatuses = Object.keys(followUpStatuses).some((id) =>
      knownGymMemberIdSet.has(id)
    );
    const hasLocalCustomScripts =
      canCustomizeScripts && Object.keys(localSavedScripts).length > 0;
    return validLocalLogs.length > 0 || hasLocalStatuses || hasLocalCustomScripts;
  }, [
    dbPersistenceReady,
    canManageMembers,
    canCustomizeScripts,
    localLogs,
    followUpStatuses,
    knownGymMemberIdSet,
    localSavedScripts,
  ]);

  const branchMembers = useMemo(() => {
    if (selectedBranchId === "all") return members;
    return members.filter((m) => m.branchId === selectedBranchId);
  }, [members, selectedBranchId]);

  const expiringMembers = useMemo(
    () => branchMembers.filter((m) => m.isExpiring),
    [branchMembers]
  );
  const pendingMembers = useMemo(
    () =>
      canViewFinancials ? branchMembers.filter((m) => m.isPending) : [],
    [branchMembers, canViewFinancials]
  );
  const overdueMembers = useMemo(
    () => branchMembers.filter((m) => m.isOverdue),
    [branchMembers]
  );
  const trialEndingMembers = useMemo(
    () => branchMembers.filter((m) => m.isTrialEnding),
    [branchMembers]
  );
  const promisedMembers = useMemo(
    () =>
      branchMembers.filter((m) => {
        const st = optimisticStates[m.id] || m.followUpState;
        return st?.status === "promised" && Boolean(st.promiseDate);
      }),
    [branchMembers, optimisticStates]
  );
  const pendingTotal = useMemo(
    () =>
      canViewFinancials && !balancesUnavailable
        ? pendingMembers.reduce((sum, m) => sum + m.dueAmount, 0)
        : null,
    [pendingMembers, canViewFinancials, balancesUnavailable]
  );

  const visiblePlans = useMemo(() => {
    if (selectedBranchId === "all") return plans;
    return plans.filter(
      (p) => !p.branchId || p.branchId === selectedBranchId
    );
  }, [plans, selectedBranchId]);

  const renewPlans = useMemo(() => {
    if (!renewMember) return [];
    return plans.filter(
      (p) => !p.branchId || p.branchId === renewMember.branchId
    );
  }, [plans, renewMember]);

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = branchMembers.filter((m) => {
      const st = optimisticStates[m.id] || m.followUpState;
      if (activeTab === "expiring" && !m.isExpiring) return false;
      if (activeTab === "pending" && (!canViewFinancials || !m.isPending))
        return false;
      if (activeTab === "overdue" && !m.isOverdue) return false;
      if (activeTab === "trial_ending" && !m.isTrialEnding) return false;
      if (
        activeTab === "promised" &&
        !(st?.status === "promised" && Boolean(st.promiseDate))
      )
        return false;

      if (selectedPlanId !== "all" && m.planId !== selectedPlanId) return false;

      if (q) {
        const matchName = m.fullName.toLowerCase().includes(q);
        const matchPhone = m.phone.toLowerCase().includes(q);
        if (!matchName && !matchPhone) return false;
      }

      return true;
    });

    const effectiveSort =
      !canViewFinancials && sortBy === "balance" ? "urgency" : sortBy;

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (effectiveSort === "name") return a.fullName.localeCompare(b.fullName);
      if (effectiveSort === "balance") return b.dueAmount - a.dueAmount;

      if (activeTab === "expiring" || activeTab === "trial_ending") {
        return a.daysDiff - b.daysDiff;
      }
      if (activeTab === "pending") {
        if (b.daysOverdue !== a.daysOverdue)
          return b.daysOverdue - a.daysOverdue;
        return b.dueAmount - a.dueAmount;
      }
      if (activeTab === "overdue") {
        return b.daysDiff - a.daysDiff;
      }

      const rank = (m: FollowUpMember) => {
        if (m.isTrialEnding) return 0;
        if (m.isExpiring) return 1;
        if (m.isOverdue) return 2;
        return 3;
      };
      const ra = rank(a);
      const rb = rank(b);
      if (ra !== rb) return ra - rb;
      if (ra === 0 || ra === 1) return a.daysDiff - b.daysDiff;
      if (ra === 2) return b.daysDiff - a.daysDiff;
      return b.daysOverdue - a.daysOverdue;
    });

    return sorted;
  }, [
    branchMembers,
    optimisticStates,
    activeTab,
    canViewFinancials,
    selectedPlanId,
    searchQuery,
    sortBy,
  ]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredAndSorted.length / rowsPerPage)
  );
  const safePage = Math.min(currentPage, totalPages);
  const paginatedMembers = useMemo(() => {
    const start = (safePage - 1) * rowsPerPage;
    return filteredAndSorted.slice(start, start + rowsPerPage);
  }, [filteredAndSorted, safePage, rowsPerPage]);

  const allActivitiesList: FollowUpActivityRecord[] = useMemo(() => {
    if (!dbPersistenceReady) {
      return localLogs.map((l) => ({
        id: l.id,
        memberId: l.memberId,
        memberName: l.memberName,
        branchId: branches[0]?.id || "",
        eventType: l.outcome.includes("(initiated)")
          ? "initiated"
          : "outcome_logged",
        channel: l.channel.toLowerCase(),
        outcome: l.outcome,
        note: l.note || null,
        nextFollowUpDate: null,
        promiseDate: null,
        promiseAmount: null,
        recordedByName: "This browser",
        createdAt: l.date,
      }));
    }

    const seenIds = new Set<string>();
    const combined: FollowUpActivityRecord[] = [];
    for (const item of [...optimisticActivities, ...initialActivities]) {
      if (!seenIds.has(item.id)) {
        seenIds.add(item.id);
        combined.push(item);
      }
    }
    return combined;
  }, [
    dbPersistenceReady,
    localLogs,
    branches,
    optimisticActivities,
    initialActivities,
  ]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return allActivitiesList.filter((entry) => {
      if (selectedBranchId !== "all" && entry.branchId !== selectedBranchId)
        return false;
      if (logMemberFilterId && entry.memberId !== logMemberFilterId)
        return false;
      const chLabel = normalizeChannelLabel(entry.channel);
      if (logChannelFilter !== "all" && chLabel !== logChannelFilter)
        return false;
      if (!q) return true;
      return (
        entry.memberName.toLowerCase().includes(q) ||
        entry.outcome.toLowerCase().includes(q) ||
        entry.recordedByName.toLowerCase().includes(q) ||
        (entry.note ? entry.note.toLowerCase().includes(q) : false)
      );
    });
  }, [
    allActivitiesList,
    selectedBranchId,
    logMemberFilterId,
    logChannelFilter,
    logSearch,
  ]);

  const filteredScripts = useMemo(() => {
    const q = scriptSearch.trim().toLowerCase();
    return scriptsList.filter((s) => {
      if (
        scriptCategoryFilter !== "all" &&
        s.category !== scriptCategoryFilter
      )
        return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.template.toLowerCase().includes(q) ||
        s.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [scriptsList, scriptCategoryFilter, scriptSearch]);

  function handleBranchFilterChange(nextBranchId: string) {
    setSelectedBranchId(nextBranchId);
    setSelectedPlanId("all");
    setCurrentPage(1);
    if (typeof document !== "undefined") {
      document.cookie = `gymapra_branch_${gymId}=${encodeURIComponent(
        nextBranchId
      )}; path=/; max-age=2592000; samesite=lax`;
    }
    const query =
      nextBranchId === "all"
        ? `?branchId=all`
        : `?branchId=${encodeURIComponent(nextBranchId)}`;
    startTransition(() => {
      router.push(`/app/${gymId}/follow-ups${query}`);
    });
  }

  function appendLocalLogFallback(
    member: { id: string; fullName: string },
    channel: LogChannel,
    outcome: string,
    note?: string
  ) {
    try {
      const nextStatus =
        channel === "Promise" ? outcome : `${channel} · ${outcome}`;
      const nextMap = { ...followUpStatuses, [member.id]: nextStatus };
      localStorage.setItem(
        "gymapra_followup_status_map",
        JSON.stringify(nextMap)
      );
      localStorage.setItem(`gymapra_followup_${member.id}`, nextStatus);

      const newLog: LocalFollowUpLog = {
        id: generateIdemKey("local"),
        memberId: member.id,
        memberName: member.fullName,
        channel,
        outcome,
        note: note?.trim() || undefined,
        date: todayStr,
      };
      const updatedLogs = [newLog, ...localLogs].slice(0, 150);
      localStorage.setItem(
        `gymapra_followup_logs_${gymId}`,
        JSON.stringify(updatedLogs)
      );
      emitStorageChange();
    } catch {
      // Ignore storage errors cleanly
    }
  }

  function getStatusSummaryText(m: FollowUpMember): string {
    if (m.isOverdue) {
      return `expired ${Math.abs(m.daysDiff)}d ago on ${m.formattedEndDate}`;
    }
    if (m.isTrialEnding) {
      return m.daysDiff === 0
        ? "trial ends today"
        : `trial ends in ${m.daysDiff}d (${m.formattedEndDate})`;
    }
    if (m.isExpiring) {
      return m.daysDiff === 0
        ? "ends today"
        : `ends in ${m.daysDiff}d (${m.formattedEndDate})`;
    }
    if (!canViewFinancials || m.isBalanceKnown === false) {
      return "membership follow-up";
    }
    return `₹${m.dueAmount.toLocaleString("en-IN")} balance pending`;
  }

  function interpolateMemberScript(
    template: string,
    member: FollowUpMember
  ): string {
    const state = optimisticStates[member.id] || member.followUpState;
    return interpolateFollowUpScript(template, {
      fullName: member.fullName,
      planName: member.planName,
      dueAmount: canViewFinancials ? member.dueAmount : null,
      isBalanceKnown: canViewFinancials ? member.isBalanceKnown !== false : false,
      formattedEndDate: member.formattedEndDate,
      statusInfo: getStatusSummaryText(member),
      gymName,
      promiseDateLabel: state?.promiseDate
        ? formatDisplayDate(state.promiseDate)
        : undefined,
      promiseAmount: canViewFinancials ? state?.promiseAmount : null,
    });
  }

  async function recordInitiatedTouch(
    member: FollowUpMember,
    channel: "call" | "whatsapp"
  ) {
    const labelChannel: LogChannel = channel === "whatsapp" ? "WhatsApp" : "Call";
    const initiatedOutcome =
      channel === "whatsapp"
        ? "WhatsApp opened (initiated)"
        : "Call dialer opened (initiated)";

    if (!dbPersistenceReady) {
      appendLocalLogFallback(
        { id: member.id, fullName: member.fullName },
        labelChannel,
        initiatedOutcome
      );
      return;
    }

    const res = await recordFollowUpActivityAction({
      gymId,
      branchId: member.branchId,
      memberId: member.id,
      membershipId: member.membershipId,
      eventType: "initiated",
      channel,
      outcome: initiatedOutcome,
      idempotencyKey: generateIdemKey(`init-${member.id}`),
    });

    if (res?.persistencePendingMigration) {
      appendLocalLogFallback(
        { id: member.id, fullName: member.fullName },
        labelChannel,
        initiatedOutcome
      );
      return;
    }

    if (res?.success) {
      const nowIso = new Date().toISOString();
      setOptimisticActivities((prev) => [
        {
          id: res.activityId || generateIdemKey("act"),
          memberId: member.id,
          memberName: member.fullName,
          branchId: member.branchId,
          eventType: "initiated",
          channel,
          outcome: initiatedOutcome,
          recordedByName: "You",
          createdAt: res.createdAt || nowIso,
        },
        ...prev,
      ]);
      setOptimisticStates((prev) => {
        const existing = prev[member.id] || member.followUpState;
        return {
          ...prev,
          [member.id]: {
            ...(existing || { memberId: member.id, status: "pending" }),
            memberId: member.id,
            status:
              existing?.status && existing.status !== "pending"
                ? existing.status
                : "pending",
            lastChannel: channel,
            lastOutcome: initiatedOutcome,
            lastActivityAt: nowIso,
          },
        };
      });
    }
  }

  function handleWhatsApp(member: FollowUpMember) {
    const cleanPhone = (member.phone || "").replace(/\D/g, "");
    if (cleanPhone.length < 7) return;
    const waPhone = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

    const state = optimisticStates[member.id] || member.followUpState;
    const isPromised = Boolean(
      state?.status === "promised" && state.promiseDate
    );

    const scriptCategory: FollowUpScriptCategory =
      canViewFinancials && member.isPending
        ? "outstanding_dues"
        : isPromised
        ? "promise_to_pay"
        : member.isOverdue
        ? "renewal"
        : "expiry";

    const matchingScript =
      scriptsList.find((s) => s.category === scriptCategory) ||
      scriptsByKey.gentle ||
      DEFAULT_FOLLOW_UP_SCRIPTS.gentle;

    const message = interpolateMemberScript(matchingScript.template, member);
    const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(
      message
    )}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
    void recordInitiatedTouch(member, "whatsapp");
  }

  function openLogDialog(
    member: FollowUpMember,
    defaultChannel: LogChannel = "Call"
  ) {
    logIdemKeyRef.current = null;
    logIdemDraftRef.current = null;
    setLogError(null);
    setLogModalMember(member);
    setLogChannel(defaultChannel);
    setLogOutcome(
      defaultChannel === "WhatsApp"
        ? "Sent reminder"
        : defaultChannel === "Promise"
        ? `Promised ${formatDisplayDate(todayStr)}`
        : "Spoke to member"
    );
    setNextFollowUpDateInput("");
    setPromiseDateInput(todayStr);
    setPromiseAmountInput(
      canViewFinancials &&
        member.isBalanceKnown !== false &&
        member.dueAmount > 0
        ? String(member.dueAmount)
        : ""
    );
    setLogNote("");
  }

  async function handleSaveLog(e: React.FormEvent) {
    e.preventDefault();
    if (!logModalMember || logSubmitting) return;
    setLogError(null);

    if (nextFollowUpDateInput && nextFollowUpDateInput < todayStr) {
      setLogError("Next follow-up date cannot be in the past.");
      return;
    }

    if (logChannel === "Promise") {
      if (!promiseDateInput || promiseDateInput < todayStr) {
        setLogError("Promise-to-pay date cannot be in the past.");
        return;
      }
    }

    let parsedPromiseAmount: number | null = null;
    if (canViewFinancials && promiseAmountInput.trim()) {
      const n = Number(promiseAmountInput);
      if (!Number.isFinite(n) || n <= 0) {
        setLogError("Promise amount must be greater than ₹0.");
        return;
      }
      parsedPromiseAmount = n;
    }

    const outcomeText =
      logChannel === "Promise" && promiseDateInput
        ? `Promised ${formatDisplayDate(promiseDateInput)}`
        : logOutcome;

    if (!dbPersistenceReady) {
      appendLocalLogFallback(
        { id: logModalMember.id, fullName: logModalMember.fullName },
        logChannel,
        outcomeText,
        logNote
      );
      setLogModalMember(null);
      return;
    }

    const draftSig = `${logModalMember.id}|${logChannel}|${outcomeText}|${nextFollowUpDateInput}|${promiseDateInput}|${promiseAmountInput}|${logNote.trim()}`;
    if (!logIdemKeyRef.current || logIdemDraftRef.current !== draftSig) {
      logIdemKeyRef.current = generateIdemKey(`act-${logModalMember.id}`);
      logIdemDraftRef.current = draftSig;
    }

    setLogSubmitting(true);
    try {
      const res = await recordFollowUpActivityAction({
        gymId,
        branchId: logModalMember.branchId,
        memberId: logModalMember.id,
        membershipId: logModalMember.membershipId,
        eventType: "outcome_logged",
        channel: toActionChannel(logChannel),
        outcome: outcomeText,
        note: logNote.trim() || null,
        nextFollowUpDate: nextFollowUpDateInput || null,
        promiseDate: logChannel === "Promise" ? promiseDateInput : null,
        promiseAmount: logChannel === "Promise" ? parsedPromiseAmount : null,
        idempotencyKey: logIdemKeyRef.current,
      });

      if (res?.persistencePendingMigration) {
        appendLocalLogFallback(
          { id: logModalMember.id, fullName: logModalMember.fullName },
          logChannel,
          outcomeText,
          logNote
        );
        setActionBanner(
          "Saved in browser only because the Supabase follow-ups migration has not been applied yet."
        );
        setLogModalMember(null);
        return;
      }

      if (!res?.success) {
        setLogError(res?.error || "Failed to save follow-up activity.");
        return;
      }

      const nowIso = new Date().toISOString();
      const targetMember = logModalMember;
      setOptimisticActivities((prev) => [
        {
          id: res.activityId || generateIdemKey("act"),
          memberId: targetMember.id,
          memberName: targetMember.fullName,
          branchId: targetMember.branchId,
          eventType: "outcome_logged",
          channel: toActionChannel(logChannel),
          outcome: outcomeText,
          note: logNote.trim() || null,
          nextFollowUpDate: nextFollowUpDateInput || null,
          promiseDate: logChannel === "Promise" ? promiseDateInput : null,
          promiseAmount: logChannel === "Promise" ? parsedPromiseAmount : null,
          recordedByName: "You",
          createdAt: res.createdAt || nowIso,
        },
        ...prev,
      ]);

      setOptimisticStates((prev) => ({
        ...prev,
        [targetMember.id]: {
          memberId: targetMember.id,
          status: logChannel === "Promise" ? "promised" : "contacted",
          lastChannel: toActionChannel(logChannel),
          lastOutcome: outcomeText,
          lastNote: logNote.trim() || null,
          nextFollowUpDate: nextFollowUpDateInput || null,
          promiseDate: logChannel === "Promise" ? promiseDateInput : null,
          promiseAmount: logChannel === "Promise" ? parsedPromiseAmount : null,
          lastActivityAt: nowIso,
        },
      }));

      logIdemKeyRef.current = null;
      logIdemDraftRef.current = null;
      setLogModalMember(null);
      startTransition(() => router.refresh());
    } finally {
      setLogSubmitting(false);
    }
  }

  function openEditScriptDialog(script: FollowUpScriptItem) {
    setScriptError(null);
    setEditingScript(script);
    setDraftTitle(script.title);
    setDraftCategory(script.category);
    setDraftTemplate(script.template);
    setScriptModalMode("edit");
  }

  function openCreateScriptDialog() {
    setScriptError(null);
    setEditingScript(null);
    setDraftTitle("");
    setDraftCategory("general");
    setDraftTemplate(
      "Hi {memberName}, friendly update from {gymName} regarding your {planName} membership ({statusInfo})."
    );
    setScriptModalMode("create");
  }

  const templateValidation = useMemo(
    () => validateScriptTemplate(draftTemplate),
    [draftTemplate]
  );

  async function handleSaveScript(e: React.FormEvent) {
    e.preventDefault();
    if (scriptSaving) return;
    setScriptError(null);

    if (!templateValidation.valid) {
      setScriptError(templateValidation.error || "Invalid message template.");
      return;
    }

    if (!dbPersistenceReady) {
      const key = editingScript?.key || `custom_${Date.now()}`;
      const updated = {
        ...localSavedScripts,
        [key]: {
          key,
          title: draftTitle.trim() || "Custom script",
          category: draftCategory,
          categoryLabel: SCRIPT_CATEGORY_LABELS[draftCategory],
          template: draftTemplate.trim(),
        },
      };
      try {
        localStorage.setItem(
          "gymapra_followup_scripts",
          JSON.stringify(updated)
        );
        emitStorageChange();
      } catch {
        // Ignore storage failure
      }
      setScriptModalMode("closed");
      return;
    }

    setScriptSaving(true);
    try {
      const res = await saveFollowUpScriptAction({
        gymId,
        scriptId: editingScript?.id || null,
        scriptKey: editingScript?.key || null,
        category: draftCategory,
        title: draftTitle.trim(),
        template: draftTemplate.trim(),
      });

      if (res?.persistencePendingMigration) {
        setScriptError(
          res.error ||
            "Run the pending Supabase migration before saving gym-wide scripts."
        );
        return;
      }

      if (!res?.success || !res.script) {
        setScriptError(res?.error || "Failed to save message script.");
        return;
      }

      const savedItem: FollowUpScriptItem = {
        id: res.script.id,
        key: res.script.key || `custom_${res.script.id}`,
        title: res.script.title,
        category: res.script.category as FollowUpScriptCategory,
        categoryLabel:
          SCRIPT_CATEGORY_LABELS[
            res.script.category as FollowUpScriptCategory
          ] || "General",
        template: res.script.template,
        isDefault: Boolean(DEFAULT_FOLLOW_UP_SCRIPTS[res.script.key || ""]),
        isActive: true,
      };

      setCustomScriptsOverlay((prev) => {
        const base = prev ?? initialCustomScripts;
        const filtered = base.filter(
          (item) => item.id !== savedItem.id && item.key !== savedItem.key
        );
        return [...filtered, savedItem];
      });

      setScriptModalMode("closed");
      startTransition(() => router.refresh());
    } finally {
      setScriptSaving(false);
    }
  }

  function handleResetScript(key: string) {
    const def = DEFAULT_FOLLOW_UP_SCRIPTS[key];
    if (!def) return;
    if (!dbPersistenceReady) {
      const next = { ...localSavedScripts };
      delete next[key];
      try {
        localStorage.setItem("gymapra_followup_scripts", JSON.stringify(next));
        emitStorageChange();
      } catch {
        // Ignore storage failure
      }
    }
    setDraftTitle(def.title);
    setDraftCategory(def.category);
    setDraftTemplate(def.template);
  }

  async function handleArchiveScript(script: FollowUpScriptItem) {
    if (!script.id || !dbPersistenceReady) return;
    const res = await archiveFollowUpScriptAction({
      gymId,
      scriptId: script.id,
    });
    if (!res?.success) {
      setActionBanner(res?.error || "Failed to archive script.");
      return;
    }
    setCustomScriptsOverlay((prev) =>
      (prev ?? initialCustomScripts).filter((item) => item.id !== script.id)
    );
    startTransition(() => router.refresh());
  }

  async function handleMigrateLocalStorage() {
    if (localMigrationLoading || !dbPersistenceReady) return;
    setLocalMigrationLoading(true);
    setActionBanner(null);

    try {
      const scriptsToImport = canCustomizeScripts
        ? Object.entries(localSavedScripts)
            .filter(([, s]) => s && s.template)
            .map(([key, s]) => ({
              key,
              category: (s.category || "general") as FollowUpScriptCategory,
              title: s.title || "Migrated script",
              template: s.template || "",
            }))
        : [];

      const loggedMemberIds = new Set(localLogs.map((l) => l.memberId));
      const statusNotesToImport = Object.entries(followUpStatuses)
        .filter(
          ([memberId, text]) =>
            Boolean(text) &&
            !loggedMemberIds.has(memberId) &&
            knownGymMemberIdSet.has(memberId)
        )
        .map(([memberId, statusText]) => ({
          memberId,
          statusText: String(statusText),
        }));

      const res = await importLocalFollowUpsAction({
        gymId,
        logs: localLogs.map((l) => ({
          clientId: l.id,
          memberId: l.memberId,
          channel: l.channel,
          outcome: l.outcome,
          note: l.note,
          date: /^\d{4}-\d{2}-\d{2}$/.test(l.date) ? l.date : todayStr,
        })),
        statusNotes: statusNotesToImport,
        scripts: scriptsToImport,
      });

      if (!res?.success) {
        setActionBanner(res?.error || "Failed to import browser notes.");
        return;
      }

      const importedLogIdSet = new Set(res.importedLogIds || []);
      const importedMemberIdSet = new Set(res.importedMemberIds || []);
      const importedScriptKeySet = new Set(res.importedScriptKeys || []);

      try {
        // 1. Keep rejected/skipped logs for this gym intact; only clear confirmed imported IDs
        const remainingLogs = localLogs.filter((l) => !importedLogIdSet.has(l.id));
        const membersWithRemainingLogs = new Set(remainingLogs.map((l) => l.memberId));
        if (remainingLogs.length === 0) {
          localStorage.removeItem(`gymapra_followup_logs_${gymId}`);
        } else {
          localStorage.setItem(
            `gymapra_followup_logs_${gymId}`,
            JSON.stringify(remainingLogs)
          );
        }

        // 2. Preserve status entries belonging to unrelated gyms or unimported/partially failed members
        const remainingStatuses = { ...followUpStatuses };
        importedMemberIdSet.forEach((memberId) => {
          if (!membersWithRemainingLogs.has(memberId)) {
            delete remainingStatuses[memberId];
            localStorage.removeItem(`gymapra_followup_${memberId}`);
          }
        });
        if (Object.keys(remainingStatuses).length === 0) {
          localStorage.removeItem("gymapra_followup_status_map");
        } else {
          localStorage.setItem(
            "gymapra_followup_status_map",
            JSON.stringify(remainingStatuses)
          );
        }

        // 3. Preserve scripts that were rejected or skipped
        const remainingScripts = { ...localSavedScripts };
        importedScriptKeySet.forEach((key) => {
          delete remainingScripts[key];
        });
        if (Object.keys(remainingScripts).length === 0) {
          localStorage.removeItem("gymapra_followup_scripts");
        } else {
          localStorage.setItem(
            "gymapra_followup_scripts",
            JSON.stringify(remainingScripts)
          );
        }

        emitStorageChange();
      } catch {
        // Ignore storage cleanup error
      }

      const untouchedCount =
        (res.skippedLogs || 0) + (res.rejectedLogs || 0);
      setActionBanner(
        `Imported ${res.importedLogs || 0} log(s) and ${
          res.importedScripts || 0
        } script(s) into workspace history.${
          untouchedCount > 0
            ? ` Preserved ${untouchedCount} unmatched/rejected local item(s).`
            : ""
        }`
      );
      startTransition(() => router.refresh());
    } finally {
      setLocalMigrationLoading(false);
    }
  }

  function openPaymentModal(member?: FollowUpMember) {
    setPaymentTargetMember(member || null);
    setPaymentModalOpen(true);
  }

  const showTrialCard = trialEndingMembers.length > 0;

  function getScriptPreviewSample(scriptKey?: string | null): FollowUpMember {
    const isUrgent = scriptKey === "urgent";
    const isPartial = scriptKey === "partial";
    const isPromise = scriptKey === "promise_reminder";
    return {
      id: "sample-preview",
      memberId: "sample-preview",
      membershipId: "sample-preview",
      code: "",
      fullName: "Aarav Sharma",
      phone: "9822011223",
      branchId: branches[0]?.id || "b1",
      branchName: branches[0]?.name || "Main Branch",
      planId: "p1",
      planName: "Quarterly Plan",
      planPrice: 4500,
      totalPaid: isPartial ? 3000 : 4500,
      dueAmount: 1500,
      isBalanceKnown: true,
      endDate: todayStr,
      formattedEndDate: formatDisplayDate(todayStr),
      startDate: todayStr,
      formattedStartDate: formatDisplayDate(todayStr),
      daysDiff: isUrgent ? -3 : 2,
      daysOverdue: isUrgent ? 3 : 0,
      isExpiring: !isUrgent && !isPartial && !isPromise,
      isPending: isPartial,
      isOverdue: isUrgent,
      isTrialEnding: false,
      isTrial: false,
      membershipStatus: isUrgent ? "expired" : "active",
      followUpState: isPromise
        ? {
            memberId: "sample-preview",
            status: "promised",
            promiseDate: todayStr,
            promiseAmount: 1500,
          }
        : null,
    };
  }

  const sampleMemberForPreview = getScriptPreviewSample(
    editingScript?.key || previewScriptKey || "gentle"
  );

  const previewModalScript = previewScriptKey
    ? scriptsByKey[previewScriptKey] || null
    : null;

  const categorySectionTitle =
    activeTab === "expiring"
      ? "Expiring memberships"
      : activeTab === "pending"
      ? "Pending dues"
      : activeTab === "overdue"
      ? "Expired memberships"
      : activeTab === "trial_ending"
      ? "Trials ending soon"
      : activeTab === "promised"
      ? "Promised payments"
      : "Members requiring attention";

  return (
    <div className="space-y-4 text-foreground">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Target className="w-5 h-5 text-primary shrink-0" aria-hidden="true" />
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
            Follow-ups &amp; Dues
          </h1>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="text-xs font-medium text-muted-foreground">
            {formatDisplayDate(todayStr)}
          </span>
          {canRecordPayments && (
            <button
              type="button"
              onClick={() => openPaymentModal()}
              className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Record payment</span>
            </button>
          )}
        </div>
      </div>

      {/* Sync / Migration Notice Banner */}
      {actionBanner && (
        <div className="rounded-lg border border-info-border bg-info-bg text-info-foreground px-3.5 py-2.5 text-xs flex items-center justify-between gap-3">
          <span>{actionBanner}</span>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            aria-label="Dismiss notice"
            className="shrink-0 hover:opacity-80 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeDbMigrationNeeded && (
        <div className="rounded-lg border border-warning-border bg-warning-bg text-warning-foreground px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2.5">
          <span>
            This browser has legacy follow-up notes or scripts saved locally.
            Import them into your gym&apos;s permanent history once.
          </span>
          <button
            type="button"
            disabled={localMigrationLoading}
            onClick={handleMigrateLocalStorage}
            className="min-h-[32px] px-3 rounded-lg bg-card border border-border-strong text-foreground font-semibold inline-flex items-center gap-1.5 hover:bg-hover cursor-pointer disabled:opacity-50"
          >
            {localMigrationLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>Import local notes &amp; scripts</span>
          </button>
        </div>
      )}

      {/* 3-Tab Underline Navigation: Follow-ups | Activity logs | Scripts */}
      <nav
        role="tablist"
        aria-label="Follow-up sections"
        className="flex items-center gap-1 border-b border-border overflow-x-auto"
      >
        {(
          [
            { id: "queue", label: "Follow-ups", icon: Clock },
            { id: "logs", label: "Activity logs", icon: History },
            { id: "scripts", label: "Scripts", icon: MessageSquareText },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = sectionTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSectionTab(tab.id)}
              className={`min-h-[42px] px-3 sm:px-4 py-2 border-b-2 text-xs sm:text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* SECTION 1: FOLLOW-UPS QUEUE */}
      {sectionTab === "queue" && (
        <div className="space-y-4">
          {/* Compact KPI Filters (B-Inline mobile, Stacked desktop) */}
          <KpiGrid ariaLabel="Follow-up categories">
            <KpiCard
              solid
              density="responsive"
              label="Expiring soon"
              value={expiringMembers.length}
              variant="amber"
              icon={<Calendar />}
              subtext="1 – 7 days"
              active={activeTab === "expiring"}
              onClick={() => {
                setActiveTab((prev) =>
                  prev === "expiring" ? "all" : "expiring"
                );
                setCurrentPage(1);
              }}
            />
            {pendingTotal !== null && (
              <KpiCard
                solid
                density="responsive"
                label="Pending dues"
                value={`₹${pendingTotal.toLocaleString("en-IN")}`}
                variant="green"
                icon={<Wallet />}
                subtext={`${pendingMembers.length} ${
                  pendingMembers.length === 1 ? "member" : "members"
                }`}
                active={activeTab === "pending"}
                onClick={() => {
                  setActiveTab((prev) =>
                    prev === "pending" ? "all" : "pending"
                  );
                  setCurrentPage(1);
                }}
              />
            )}
            <KpiCard
              solid
              density="responsive"
              label="Expired"
              value={overdueMembers.length}
              variant="red"
              icon={<XCircle />}
              subtext="Requires renewal"
              active={activeTab === "overdue"}
              onClick={() => {
                setActiveTab((prev) =>
                  prev === "overdue" ? "all" : "overdue"
                );
                setCurrentPage(1);
              }}
            />
            {showTrialCard && (
              <KpiCard
                solid
                density="responsive"
                label="Trial ending"
                value={trialEndingMembers.length}
                variant="purple"
                icon={<Hourglass />}
                subtext="1 – 3 days"
                active={activeTab === "trial_ending"}
                onClick={() => {
                  setActiveTab((prev) =>
                    prev === "trial_ending" ? "all" : "trial_ending"
                  );
                  setCurrentPage(1);
                }}
              />
            )}
          </KpiGrid>

          {/* Members Requiring Attention Panel */}
          <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
                  {categorySectionTitle}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {filteredAndSorted.length} of {branchMembers.length} members
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {promisedMembers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab((prev) =>
                        prev === "promised" ? "all" : "promised"
                      );
                      setCurrentPage(1);
                    }}
                    className={`min-h-[30px] px-2.5 rounded-md border text-xs font-semibold cursor-pointer ${
                      activeTab === "promised"
                        ? "bg-accent text-accent-foreground border-primary"
                        : "bg-card text-muted-foreground border-border hover:text-foreground"
                    }`}
                  >
                    Promised ({promisedMembers.length})
                  </button>
                )}

                {(activeTab !== "all" ||
                  selectedPlanId !== "all" ||
                  (canSelectAllBranches && selectedBranchId !== "all") ||
                  searchQuery) && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("all");
                      setSelectedPlanId("all");
                      if (canSelectAllBranches && selectedBranchId !== "all") {
                        handleBranchFilterChange("all");
                      }
                      setSearchQuery("");
                      setCurrentPage(1);
                    }}
                    className="text-xs font-semibold text-accent-foreground hover:underline cursor-pointer"
                  >
                    Clear filters
                  </button>
                )}
              </div>
            </div>

            {/* Search + Sort + Plan/Branch Filters */}
            <div className="flex flex-col md:flex-row md:items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder="Search member by name or phone..."
                  aria-label="Search follow-up members"
                  className="w-full min-h-[38px] pl-9 pr-8 rounded-lg bg-input-bg border border-input text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setCurrentPage(1);
                    }}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex items-center">
                  <ArrowUpDown className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 pointer-events-none" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    aria-label="Sort follow-ups"
                    className="min-h-[38px] pl-8 pr-2.5 rounded-lg bg-input-bg border border-input text-xs font-semibold text-foreground"
                  >
                    <option value="urgency">Sort: Urgency</option>
                    {canViewFinancials && (
                      <option value="balance">Sort: Balance</option>
                    )}
                    <option value="name">Sort: Name</option>
                  </select>
                </div>

                {visiblePlans.length > 0 && (
                  <select
                    value={selectedPlanId}
                    onChange={(e) => {
                      setSelectedPlanId(e.target.value);
                      setCurrentPage(1);
                    }}
                    aria-label="Filter by plan"
                    className="min-h-[38px] px-2.5 rounded-lg bg-input-bg border border-input text-xs font-semibold text-foreground"
                  >
                    <option value="all">All plans</option>
                    {visiblePlans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}

                {isMultiBranch && (
                  <select
                    value={selectedBranchId}
                    onChange={(e) => handleBranchFilterChange(e.target.value)}
                    aria-label="Filter by branch"
                    className="min-h-[38px] px-2.5 rounded-lg bg-input-bg border border-input text-xs font-semibold text-foreground"
                  >
                    {canSelectAllBranches && (
                      <option value="all">All branches</option>
                    )}
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {/* Expandable Follow-up Member Cards Grid */}
            {paginatedMembers.length === 0 && balancesUnavailable ? (
              <p role="status">Payment follow-ups are unavailable. Refresh to retry.</p>
            ) : paginatedMembers.length === 0 ? (
              <div className="py-10 text-center space-y-1">
                <CheckCircle2 className="w-7 h-7 text-success-foreground mx-auto" />
                <p className="text-sm font-bold text-foreground">
                  {branchMembers.length > 0
                    ? "No matching members"
                    : "No follow-ups required"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {branchMembers.length > 0
                    ? "Try clearing filters or changing your search."
                    : "Members needing renewal or fee follow-up will appear here."}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 items-start">
                {paginatedMembers.map((member) => {
                  const isOpen = expandedMemberId === member.id;
                  const cleanPhone = (member.phone || "").replace(/\D/g, "");
                  const hasPhone = cleanPhone.length >= 7;
                  const activeState =
                    optimisticStates[member.id] || member.followUpState;
                  const localStatus = followUpStatuses[member.id];

                  const statusLabel = member.isTrialEnding
                    ? "Trial"
                    : member.isOverdue
                    ? "Expired"
                    : member.isExpiring
                    ? "Expiring soon"
                    : "Active";

                  const statusClass =
                    member.isOverdue
                      ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                      : member.isExpiring || member.isTrialEnding
                      ? "bg-warning-bg text-warning-foreground border-warning-border"
                      : "bg-success-bg text-success-foreground border-success-border";

                  const stateSummary = dbPersistenceReady
                    ? activeState?.lastOutcome
                      ? `${normalizeChannelLabel(
                          activeState.lastChannel || "call"
                        )} · ${activeState.lastOutcome}`
                      : null
                    : localStatus
                    ? `Note (this browser): ${localStatus}`
                    : null;

                  return (
                    <article
                      key={member.id}
                      className="min-w-0 rounded-[10px] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedMemberId((prev) =>
                            prev === member.id ? null : member.id
                          )
                        }
                        aria-expanded={isOpen}
                        className="w-full p-3 text-left grid gap-2 hover:bg-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            aria-hidden="true"
                            className="w-9 h-9 rounded-full bg-accent text-accent-foreground border border-border font-bold text-xs flex items-center justify-center shrink-0"
                          >
                            {getInitials(member.fullName)}
                          </span>
                          <div className="min-w-0 flex-1">
                            <strong className="text-[13.5px] font-bold text-foreground block leading-tight break-words">
                              {member.fullName}
                            </strong>
                            <span className="text-xs text-muted-foreground block truncate mt-0.5">
                              {member.planName}
                              {isMultiBranch && member.branchName
                                ? ` · ${member.branchName}`
                                : ""}
                            </span>
                          </div>
                          <span
                            className={`shrink-0 px-2 py-0.5 rounded-[5px] border text-[11px] font-semibold ${statusClass}`}
                          >
                            {statusLabel}
                          </span>
                          <ChevronRight
                            aria-hidden="true"
                            className={`w-4 h-4 text-muted-foreground transition-transform motion-reduce:transition-none shrink-0 ${
                              isOpen ? "rotate-90" : ""
                            }`}
                          />
                        </div>

                        {/* Multiple Follow-up Reason Tags */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {member.isExpiring && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-warning-bg text-warning-foreground border border-warning-border">
                              {member.daysDiff === 0
                                ? "Expires today"
                                : `Expires in ${member.daysDiff}d`}
                            </span>
                          )}
                          {member.isTrialEnding && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-info-bg text-info-foreground border border-info-border">
                              {member.daysDiff === 0
                                ? "Trial ends today"
                                : `Trial ${member.daysDiff}d left`}
                            </span>
                          )}
                          {member.isOverdue && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-destructive-bg text-destructive-foreground border border-destructive-border">
                              Expired {Math.abs(member.daysDiff)}d ago
                            </span>
                          )}
                          {canViewFinancials && member.isPending && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-warning-bg text-warning-foreground border border-warning-border tabular-nums">
                              ₹{member.dueAmount.toLocaleString("en-IN")} due
                            </span>
                          )}
                          {activeState?.status === "promised" &&
                            activeState.promiseDate && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-[5px] text-[11px] font-semibold bg-info-bg text-info-foreground border border-info-border">
                                Promised{" "}
                                {formatDisplayDate(activeState.promiseDate)}
                              </span>
                            )}
                        </div>

                        {/* Last follow-up contact indicator */}
                        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span className="truncate">
                            {stateSummary
                              ? stateSummary
                              : dbPersistenceReady
                              ? "No follow-up logged yet"
                              : "No outcome logged on this browser"}
                          </span>
                          {!stateSummary && (
                            <b className="text-foreground shrink-0">
                              Needs follow-up
                            </b>
                          )}
                        </div>
                      </button>

                      {/* Expanded Details */}
                      {isOpen && (
                        <div className="border-t border-divider p-3 space-y-2.5 text-xs bg-card">
                          <dl className="grid grid-cols-2 gap-2">
                            <div className="min-w-0">
                              <dt className="text-[11px] text-muted-foreground">
                                Expiry date
                              </dt>
                              <dd className="font-semibold text-foreground mt-0.5">
                                {formatDisplayDate(member.endDate)}
                              </dd>
                            </div>
                            {canViewFinancials && (
                              <div className="min-w-0">
                                <dt className="text-[11px] text-muted-foreground">
                                  Pending balance
                                </dt>
                                <dd
                                  className={`font-semibold mt-0.5 tabular-nums ${
                                    member.isBalanceKnown === false
                                      ? "text-muted-foreground"
                                      : member.dueAmount > 0
                                        ? "text-warning-foreground"
                                        : "text-foreground"
                                  }`}
                                >
                                  {balancesUnavailable ? "Unavailable" : member.isBalanceKnown === false
                                    ? "Not recorded"
                                    : `₹${member.dueAmount.toLocaleString(
                                        "en-IN"
                                      )}`}
                                </dd>
                              </div>
                            )}
                            {activeState?.nextFollowUpDate && (
                              <div className="min-w-0 col-span-2">
                                <dt className="text-[11px] text-muted-foreground">
                                  Next follow-up scheduled
                                </dt>
                                <dd className="font-semibold text-foreground mt-0.5">
                                  {formatDisplayDate(
                                    activeState.nextFollowUpDate
                                  )}
                                </dd>
                              </div>
                            )}
                          </dl>

                          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-divider">
                            {hasPhone ? (
                              <a
                                href={`tel:${cleanPhone}`}
                                onClick={() =>
                                  void recordInitiatedTouch(member, "call")
                                }
                                className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground font-semibold inline-flex items-center justify-center gap-1.5"
                              >
                                <Phone className="w-3.5 h-3.5 shrink-0" />
                                <span>Call</span>
                              </a>
                            ) : (
                              <span className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg border border-border bg-muted text-muted-foreground font-semibold inline-flex items-center justify-center gap-1.5 opacity-60">
                                <Phone className="w-3.5 h-3.5 shrink-0" />
                                <span>No phone</span>
                              </span>
                            )}

                            <button
                              type="button"
                              disabled={!hasPhone}
                              onClick={() => handleWhatsApp(member)}
                              className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-success-foreground font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
                            >
                              <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                              <span>WhatsApp</span>
                            </button>

                            <Link
                              href={`/app/${gymId}/members/${member.id}`}
                              className="flex-1 min-h-[38px] px-2.5 py-1.5 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap"
                            >
                              <span>View profile</span>
                              <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                            </Link>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            {canManageMembers ? (
                              <button
                                type="button"
                                onClick={() => openLogDialog(member, "Call")}
                                className="text-xs font-semibold text-accent-foreground hover:underline inline-flex items-center gap-1 cursor-pointer"
                              >
                                <FileEdit className="w-3.5 h-3.5" />
                                <span>Log outcome</span>
                              </button>
                            ) : (
                              <span />
                            )}

                            <div className="flex items-center gap-3">
                              {canRecordPayments && member.dueAmount > 0 && (
                                <button
                                  type="button"
                                  onClick={() => openPaymentModal(member)}
                                  className="text-xs font-semibold text-success-foreground hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <CreditCard className="w-3.5 h-3.5" />
                                  <span>Collect dues</span>
                                </button>
                              )}
                              {canManageMembers && (
                                <button
                                  type="button"
                                  onClick={() => setRenewMember(member)}
                                  className="text-xs font-semibold text-accent-foreground hover:underline inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>Renew</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            <p className="text-[11px] text-muted-foreground">
              A member may appear under multiple follow-up reasons; category KPI
              counts can overlap.
            </p>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-divider text-xs text-muted-foreground">
                <span>
                  Showing {(safePage - 1) * rowsPerPage + 1}–
                  {Math.min(safePage * rowsPerPage, filteredAndSorted.length)}{" "}
                  of {filteredAndSorted.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-hover disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="font-semibold text-foreground tabular-nums">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() =>
                      setCurrentPage((p) => Math.min(totalPages, p + 1))
                    }
                    aria-label="Next page"
                    className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card hover:bg-hover disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <select
                    value={rowsPerPage}
                    onChange={(e) => {
                      setRowsPerPage(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    aria-label="Rows per page"
                    className="h-8 px-2 rounded-lg border border-border bg-input-bg text-foreground font-semibold"
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                  </select>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* SECTION 2: ACTIVITY LOGS */}
      {sectionTab === "logs" && (
        <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
                Communication activity
              </h2>
              <p className="text-xs text-muted-foreground">
                {dbPersistenceReady
                  ? "Permanent gym communication and promise-to-pay history (append-only audit trail)."
                  : "Saved in this browser only until permanent database follow-up logs are enabled."}
              </p>
            </div>
            {logMemberFilterId && (
              <button
                type="button"
                onClick={() => setLogMemberFilterId(null)}
                className="text-xs font-semibold text-accent-foreground hover:underline cursor-pointer"
              >
                All members
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search activity notes, member, or staff..."
                aria-label="Search communication logs"
                className="w-full min-h-[38px] pl-9 pr-3 rounded-lg bg-input-bg border border-input text-xs text-foreground placeholder:text-muted-foreground"
              />
            </div>

            <select
              value={logChannelFilter}
              onChange={(e) =>
                setLogChannelFilter(e.target.value as "all" | LogChannel)
              }
              aria-label="Filter communication channel"
              className="min-h-[38px] px-2.5 rounded-lg bg-input-bg border border-input text-xs font-semibold text-foreground"
            >
              <option value="all">All channels</option>
              <option value="Call">Calls</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Desk">Desk</option>
              <option value="Promise">Promises</option>
            </select>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="py-10 text-center space-y-1">
              <History className="w-7 h-7 text-muted-foreground mx-auto" />
              <p className="text-sm font-bold text-foreground">
                {dbPersistenceReady
                  ? "No communication activity recorded yet"
                  : "No communication notes recorded in this browser"}
              </p>
              <p className="text-xs text-muted-foreground">
                Use &ldquo;Log outcome&rdquo; on any follow-up card to record a
                call outcome or promise-to-pay date.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-divider">
              {filteredLogs.map((entry) => {
                const chLabel = normalizeChannelLabel(entry.channel);
                return (
                  <div
                    key={entry.id}
                    className="py-2.5 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-accent text-accent-foreground border border-border flex items-center justify-center shrink-0 mt-0.5">
                        {chLabel === "Call" ? (
                          <Phone className="w-3.5 h-3.5" />
                        ) : (
                          <MessageSquareText className="w-3.5 h-3.5" />
                        )}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-foreground break-words">
                            {entry.memberName} · {chLabel}
                          </span>
                          {entry.eventType === "initiated" && (
                            <span className="px-1.5 py-0.5 rounded bg-muted border border-border text-[10px] font-semibold text-muted-foreground">
                              Initiated
                            </span>
                          )}
                        </div>
                        <p className="text-muted-foreground break-words">
                          {entry.outcome}
                          {entry.note ? ` — ${entry.note}` : ""}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                          <span>By {entry.recordedByName}</span>
                          {entry.promiseDate && (
                            <span>
                              · Promise: {formatDisplayDate(entry.promiseDate)}
                              {canViewFinancials && entry.promiseAmount
                                ? ` (₹${entry.promiseAmount.toLocaleString(
                                    "en-IN"
                                  )})`
                                : ""}
                            </span>
                          )}
                          {entry.nextFollowUpDate && (
                            <span>
                              · Next follow-up:{" "}
                              {formatDisplayDate(entry.nextFollowUpDate)}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <span className="text-[11px] text-muted-foreground shrink-0 whitespace-nowrap">
                      {formatActivityTimestamp(entry.createdAt)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* SECTION 3: MESSAGE SCRIPTS LIBRARY */}
      {sectionTab === "scripts" && (
        <section className="rounded-[var(--radius)] border border-border bg-card p-3.5 sm:p-4 shadow-[var(--shadow-card)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold tracking-tight text-foreground">
                Message scripts
              </h2>
              <p className="text-xs text-muted-foreground">
                {dbPersistenceReady
                  ? "Shared gym templates used when opening WhatsApp reminders."
                  : "Templates used when opening WhatsApp reminders (saved in this browser)."}
              </p>
            </div>
            {canCustomizeScripts && (
              <button
                type="button"
                onClick={openCreateScriptDialog}
                className="min-h-[36px] px-3 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New script</span>
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={scriptSearch}
                onChange={(e) => setScriptSearch(e.target.value)}
                placeholder="Search message scripts..."
                aria-label="Search message scripts"
                className="w-full min-h-[38px] pl-9 pr-3 rounded-lg bg-input-bg border border-input text-xs text-foreground placeholder:text-muted-foreground"
              />
            </div>

            <select
              value={scriptCategoryFilter}
              onChange={(e) =>
                setScriptCategoryFilter(
                  e.target.value as "all" | FollowUpScriptCategory
                )
              }
              aria-label="Filter scripts by category"
              className="min-h-[38px] px-2.5 rounded-lg bg-input-bg border border-input text-xs font-semibold text-foreground"
            >
              <option value="all">All categories</option>
              {Object.entries(SCRIPT_CATEGORY_LABELS).map(([val, label]) => (
                <option key={val} value={val}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {filteredScripts.map((script) => {
              const renderedSample = interpolateMemberScript(
                script.template,
                getScriptPreviewSample(script.key)
              );

              return (
                <article
                  key={script.key}
                  className="rounded-[var(--radius)] border border-border bg-card p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-foreground break-words">
                          {script.title}
                        </h3>
                        <span className="text-[11px] text-muted-foreground">
                          {script.categoryLabel}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-[5px] text-[10px] font-semibold bg-muted text-muted-foreground border border-border shrink-0">
                        Sample preview
                      </span>
                    </div>

                    <p className="text-xs text-foreground/90 leading-relaxed break-words">
                      {renderedSample}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-divider flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPreviewScriptKey(script.key)}
                      className="flex-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span>Preview</span>
                    </button>
                    {canCustomizeScripts && (
                      <button
                        type="button"
                        onClick={() => openEditScriptDialog(script)}
                        className="flex-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Edit</span>
                      </button>
                    )}
                    {canCustomizeScripts &&
                      dbPersistenceReady &&
                      script.id &&
                      !script.isDefault && (
                        <button
                          type="button"
                          onClick={() => void handleArchiveScript(script)}
                          aria-label={`Archive ${script.title}`}
                          className="min-h-[36px] px-2.5 py-1 rounded-lg border border-border-strong bg-card hover:bg-hover text-muted-foreground text-xs font-semibold inline-flex items-center justify-center cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Log Call / WhatsApp / Desk / Promise Dialog */}
      <ResponsiveMemberDialog
        isOpen={Boolean(logModalMember)}
        onRequestClose={() => {
          if (!logSubmitting) setLogModalMember(null);
        }}
        preventClose={logSubmitting}
        title="Log follow-up outcome"
        subtitle={
          logModalMember
            ? `${logModalMember.fullName} · ${
                dbPersistenceReady
                  ? "Recorded with your staff ID"
                  : "Stored in this browser only"
              }`
            : ""
        }
        icon={<FileEdit className="w-4 h-4" />}
        maxWidthClass="md:max-w-[460px]"
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <button
              type="button"
              disabled={logSubmitting}
              onClick={() => setLogModalMember(null)}
              className="min-h-[40px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="log-followup-form"
              disabled={logSubmitting}
              className="min-h-[40px] px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {logSubmitting && (
                <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
              )}
              <span>Save outcome</span>
            </button>
          </div>
        }
      >
        <form
          id="log-followup-form"
          onSubmit={handleSaveLog}
          className="space-y-3 text-xs"
        >
          {logError && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-destructive-bg border border-destructive-border text-destructive-foreground font-semibold"
            >
              {logError}
            </div>
          )}

          <div>
            <label
              htmlFor="fu-channel"
              className="block font-semibold text-foreground mb-1"
            >
              Channel
            </label>
            <select
              id="fu-channel"
              value={logChannel}
              onChange={(e) => setLogChannel(e.target.value as LogChannel)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-input bg-input-bg text-foreground"
            >
              <option value="Call">Call</option>
              <option value="WhatsApp">WhatsApp</option>
              <option value="Desk">Front desk</option>
              <option value="Promise">Promise-to-pay date</option>
            </select>
          </div>

          {logChannel === "Promise" ? (
            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="fu-promise-date"
                  className="block font-semibold text-foreground mb-1"
                >
                  Promised payment date
                </label>
                <input
                  id="fu-promise-date"
                  type="date"
                  required
                  min={todayStr}
                  value={promiseDateInput}
                  onChange={(e) => setPromiseDateInput(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-input bg-input-bg text-foreground"
                />
              </div>
              {canViewFinancials && (
                <div>
                  <label
                    htmlFor="fu-promise-amount"
                    className="block font-semibold text-foreground mb-1"
                  >
                    Promised amount (₹, optional)
                  </label>
                  <input
                    id="fu-promise-amount"
                    type="number"
                    min="1"
                    step="any"
                    value={promiseAmountInput}
                    onChange={(e) => setPromiseAmountInput(e.target.value)}
                    placeholder="e.g. 1500"
                    className="w-full min-h-[40px] px-3 rounded-lg border border-input bg-input-bg text-foreground"
                  />
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">
                Recording a promise schedules a reminder only and does not
                create a payment transaction.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div>
                <label
                  htmlFor="fu-outcome"
                  className="block font-semibold text-foreground mb-1"
                >
                  Outcome
                </label>
                <select
                  id="fu-outcome"
                  value={logOutcome}
                  onChange={(e) => setLogOutcome(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-input bg-input-bg text-foreground"
                >
                  <option value="Spoke to member">Spoke to member</option>
                  <option value="Sent reminder">Sent reminder</option>
                  <option value="No answer">No answer</option>
                  <option value="Busy / call later">Busy / call later</option>
                  <option value="Confirmed renewal">Confirmed renewal</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="fu-next-date"
                  className="block font-semibold text-foreground mb-1"
                >
                  Next follow-up date (optional)
                </label>
                <input
                  id="fu-next-date"
                  type="date"
                  min={todayStr}
                  value={nextFollowUpDateInput}
                  onChange={(e) => setNextFollowUpDateInput(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-input bg-input-bg text-foreground"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="fu-note"
              className="block font-semibold text-foreground mb-1"
            >
              Notes (optional)
            </label>
            <textarea
              id="fu-note"
              rows={2}
              maxLength={500}
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              placeholder="Short note for front desk"
              className="w-full p-2.5 rounded-lg border border-input bg-input-bg text-foreground"
            />
          </div>
        </form>
      </ResponsiveMemberDialog>

      {/* Edit / Create Script Dialog */}
      <ResponsiveMemberDialog
        isOpen={scriptModalMode !== "closed"}
        onRequestClose={() => {
          if (!scriptSaving) setScriptModalMode("closed");
        }}
        preventClose={scriptSaving}
        title={
          scriptModalMode === "create"
            ? "Create message script"
            : "Customize message script"
        }
        subtitle={
          dbPersistenceReady
            ? "Shared across all authorized branch staff for WhatsApp reminders"
            : "Saved in this browser for WhatsApp reminders"
        }
        icon={<MessageSquareText className="w-4 h-4" />}
        maxWidthClass="md:max-w-[520px]"
        footer={
          <div className="flex items-center justify-between gap-2 w-full">
            {editingScript && DEFAULT_FOLLOW_UP_SCRIPTS[editingScript.key] ? (
              <button
                type="button"
                disabled={scriptSaving}
                onClick={() => handleResetScript(editingScript.key)}
                className="min-h-[40px] px-3 rounded-lg border border-border-strong bg-card hover:bg-hover text-muted-foreground text-xs font-semibold cursor-pointer"
              >
                Reset default
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={scriptSaving}
                onClick={() => setScriptModalMode("closed")}
                className="min-h-[40px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="edit-script-form"
                disabled={scriptSaving || !templateValidation.valid}
                className="min-h-[40px] px-4 rounded-lg bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {scriptSaving && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin motion-reduce:animate-none" />
                )}
                <span>Save script</span>
              </button>
            </div>
          </div>
        }
      >
        <form
          id="edit-script-form"
          onSubmit={handleSaveScript}
          className="space-y-3 text-xs"
        >
          {scriptError && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-destructive-bg border border-destructive-border text-destructive-foreground font-semibold"
            >
              {scriptError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="script-title"
                className="block font-semibold text-foreground mb-1"
              >
                Script title
              </label>
              <input
                id="script-title"
                type="text"
                required
                maxLength={70}
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="e.g. Evening reminder"
                className="w-full min-h-[40px] px-3 rounded-lg border border-input bg-input-bg text-foreground"
              />
            </div>

            <div>
              <label
                htmlFor="script-category"
                className="block font-semibold text-foreground mb-1"
              >
                Category
              </label>
              <select
                id="script-category"
                value={draftCategory}
                onChange={(e) =>
                  setDraftCategory(e.target.value as FollowUpScriptCategory)
                }
                className="w-full min-h-[40px] px-3 rounded-lg border border-input bg-input-bg text-foreground"
              >
                {Object.entries(SCRIPT_CATEGORY_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="script-body"
              className="block font-semibold text-foreground mb-1"
            >
              Message text
            </label>
            <textarea
              id="script-body"
              rows={4}
              required
              maxLength={1000}
              value={draftTemplate}
              onChange={(e) => setDraftTemplate(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-input bg-input-bg text-foreground"
            />
            {!templateValidation.valid && draftTemplate.trim() && (
              <p className="text-[11px] font-semibold text-destructive-foreground mt-1">
                {templateValidation.error}
              </p>
            )}
            <p className="text-[11px] text-muted-foreground mt-1">
              Supported:{" "}
              {SUPPORTED_SCRIPT_VARIABLES.map((v) => `{${v}}`).join(", ")}
            </p>
          </div>

          <div className="rounded-lg border border-border bg-muted p-3 space-y-1">
            <span className="text-[11px] font-semibold text-muted-foreground">
              Message preview
            </span>
            <p className="text-xs text-foreground break-words">
              {interpolateMemberScript(draftTemplate, sampleMemberForPreview)}
            </p>
          </div>
        </form>
      </ResponsiveMemberDialog>

      {/* Script Preview Dialog */}
      <ResponsiveMemberDialog
        isOpen={Boolean(previewModalScript)}
        onRequestClose={() => setPreviewScriptKey(null)}
        title={previewModalScript ? previewModalScript.title : "Script preview"}
        subtitle={`Example preview using ${sampleMemberForPreview.fullName}`}
        icon={<Eye className="w-4 h-4" />}
        maxWidthClass="md:max-w-[460px]"
        footer={
          <div className="flex justify-end w-full">
            <button
              type="button"
              onClick={() => setPreviewScriptKey(null)}
              className="min-h-[40px] px-4 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold cursor-pointer"
            >
              Close
            </button>
          </div>
        }
      >
        <div className="rounded-lg border border-border bg-muted p-3.5 text-xs text-foreground leading-relaxed break-words">
          {previewModalScript
            ? interpolateMemberScript(
                previewModalScript.template,
                sampleMemberForPreview
              )
            : ""}
        </div>
      </ResponsiveMemberDialog>

      {/* Shared Record Payment Modal */}
      {canRecordPayments && (
        <RecordPaymentModal
          gymId={gymId}
          branches={branches}
          members={allMembersForPayment}
          hideTrigger
          controlledOpen={paymentModalOpen}
          onControlledClose={() => {
            setPaymentModalOpen(false);
            setPaymentTargetMember(null);
          }}
          initialMemberId={paymentTargetMember?.id}
          initialMembershipId={paymentTargetMember?.membershipId ?? null}
          initialAmount={
            paymentTargetMember &&
            paymentTargetMember.isBalanceKnown !== false &&
            paymentTargetMember.dueAmount > 0
              ? String(paymentTargetMember.dueAmount)
              : ""
          }
          onSuccess={() => {
            startTransition(() => router.refresh());
          }}
        />
      )}

      {/* Existing Renew Membership Modal (branch-filtered plans + full current membership context) */}
      {renewMember && (
        <RenewMembershipModal
          gymId={gymId}
          branchId={renewMember.branchId}
          memberId={renewMember.id}
          memberName={renewMember.fullName}
          memberPhone={renewMember.phone}
          currentPlanId={renewMember.planId}
          currentMembership={{
            planName: renewMember.planName,
            startDate: renewMember.startDate,
            endDate: renewMember.endDate,
            status: renewMember.isOverdue
              ? "expired"
              : renewMember.membershipStatus,
            daysRemaining:
              renewMember.daysDiff >= 0 ? renewMember.daysDiff : undefined,
          }}
          plans={renewPlans}
          isOpen={true}
          onClose={() => setRenewMember(null)}
          onSuccess={() => {
            setRenewMember(null);
            startTransition(() => router.refresh());
          }}
        />
      )}
    </div>
  );
}
