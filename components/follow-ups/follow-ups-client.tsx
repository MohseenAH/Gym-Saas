"use client";

import { setPreferenceCookie } from "@/lib/preference-cookie";
import {
  useState,
  useMemo,
  useRef,
  useSyncExternalStore,
  startTransition,
  type CSSProperties,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit2,
  ExternalLink,
  Eye,
  FileEdit,
  History,
  Hourglass,
  LayoutGrid,
  List,
  Loader2,
  MessageSquareText,
  Phone,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Upload,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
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
import { FormField } from "@/components/ui/form-field";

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
  hasUnknownBalanceContract?: boolean;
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

type SemanticTone = "blue" | "amber" | "red" | "purple" | "green" | "orange";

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

function FollowUpKpiTile({
  tone,
  label,
  value,
  active,
  onClick,
  icon: Icon,
}: {
  tone: SemanticTone;
  label: string;
  value: string | number;
  active: boolean;
  onClick: () => void;
  icon: typeof Calendar;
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
      className={`group relative isolate overflow-hidden flex flex-col justify-between gap-1.5 min-w-0 w-full rounded-[12px] sm:rounded-[14px] border px-3 py-2.5 sm:px-3.5 sm:py-3 text-left shadow-[var(--shadow-card)] transition-all duration-150 ease-out motion-reduce:transition-none sm:hover:-translate-y-0.5 hover:shadow-[var(--shadow-elevated)] active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
        active ? "ring-1 ring-inset ring-[var(--tone-solid)]" : ""
      }`}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-3 h-[2px] opacity-85"
        style={{
          background:
            "linear-gradient(90deg, var(--tone-solid), transparent 82%)",
        }}
      />
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <span className="text-[11.5px] sm:text-[12.5px] font-semibold text-text-secondary leading-tight truncate">
          {label}
        </span>
        <span
          className="hidden sm:inline-flex w-[26px] h-[26px] rounded-[7px] border items-center justify-center shrink-0"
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
      <span className="text-[19px] sm:text-[22px] font-bold tracking-[-0.025em] text-foreground leading-[1.12] tabular-nums truncate">
        {value}
      </span>
    </button>
  );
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
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(12);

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
      setPreferenceCookie("gymapra_branch_" + gymId, nextBranchId, 2592000);
    }
    const query =
      nextBranchId === "all"
        ? `?branchId=all`
        : `?branchId=${encodeURIComponent(nextBranchId)}`;
    startTransition(() => {
      router.push(`/app/${gymId}/follow-ups${query}`);
    });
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

  const sending = useRef(new Set<string>());
  const pending = useRef(new Map<string,string>());
  async function recordInitiatedTouch(
    member: FollowUpMember,
    channel: "call" | "whatsapp"
  ) {
    const initiatedOutcome =
      channel === "whatsapp"
        ? "WhatsApp opened (initiated)"
        : "Call dialer opened (initiated)";

    const key = member.id + ":" + channel;
    if (sending.current.has(key)) return;
    sending.current.add(key);
    const idempotencyKey = pending.current.get(key) ?? generateIdemKey("init-" + member.id);
    pending.current.set(key, idempotencyKey);
    try {
      const res = await recordFollowUpActivityAction({
        gymId,
        branchId: member.branchId,
        memberId: member.id,
        membershipId: member.membershipId,
        eventType: "initiated",
        channel,
        outcome: initiatedOutcome,
        idempotencyKey,
      });
      if (!res.success) {
        setActionBanner(res.error || "Could not record contact.");
        return;
      }
      pending.current.delete(key);
      if (!res.isDuplicate) {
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
    } catch {
      setActionBanner("Contact logging unconfirmed. Retry to confirm.");
    } finally {
      sending.current.delete(key);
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
      branchName: branches.length > 1 ? branches[0]?.name || "" : "",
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
      ? "Expiring soon"
      : activeTab === "pending"
      ? "Pending dues"
      : activeTab === "overdue"
      ? "Expired"
      : activeTab === "trial_ending"
      ? "Trial ending"
      : activeTab === "promised"
      ? "Promised"
      : "Follow-up queue";

  const activityCountByMemberId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const act of allActivitiesList) {
      counts.set(act.memberId, (counts.get(act.memberId) || 0) + 1);
    }
    return counts;
  }, [allActivitiesList]);

  const branchSubtitleLabel = useMemo(() => {
    if (selectedBranchId === "all") {
      return isMultiBranch ? "All branches" : branches[0]?.name || gymName;
    }
    return (
      branches.find((b) => b.id === selectedBranchId)?.name || gymName
    );
  }, [selectedBranchId, isMultiBranch, branches, gymName]);

  const hasSecondaryFilters =
    selectedPlanId !== "all" ||
    sortBy !== "urgency" ||
    (canSelectAllBranches && selectedBranchId !== "all");

  const hasAnyActiveFilter =
    activeTab !== "all" || hasSecondaryFilters || searchQuery.trim().length > 0;

  return (
    <div className="space-y-3.5 sm:space-y-4 text-foreground">
      {/* Header: Follow-ups & dues + branch & total due subtitle left | Script library button right */}
      {sectionTab !== "scripts" && (
        <div className="flex flex-wrap items-start sm:items-center justify-between gap-2.5">
          <div className="min-w-0 space-y-0.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-[-0.025em] text-foreground leading-tight truncate">
              Follow-ups &amp; dues
            </h1>
            <p className="text-[12.5px] sm:text-[13px] text-muted-foreground truncate tabular-nums">
              {branchSubtitleLabel}
              {pendingTotal !== null
                ? ` · ₹${pendingTotal.toLocaleString("en-IN")} due`
                : ""}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {sectionTab === "queue" ? (
              <button
                type="button"
                onClick={() => setSectionTab("scripts")}
                className="min-h-[38px] px-3 sm:px-3.5 rounded-[9px] bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shadow-[var(--shadow-card)]"
              >
                <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                <span>Script library</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSectionTab("queue")}
                className="min-h-[38px] px-3 sm:px-3.5 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                <span>Follow-ups</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Sync / Migration Notice Banner */}
      {actionBanner && (
        <div className="rounded-[12px] border border-info-border bg-info-bg text-info-foreground px-3.5 py-2.5 text-xs flex items-center justify-between gap-3">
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
        <div className="rounded-[12px] border border-warning-border bg-warning-bg text-warning-foreground px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2.5">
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

      {/* Compact Section Switcher (visible in Activity logs; hidden in queue & standalone Script library) */}
      {sectionTab === "logs" && (
        <nav
          role="tablist"
          aria-label="Follow-up sections"
          className="flex sm:inline-flex w-full sm:w-auto p-1 rounded-[var(--radius)] border border-border bg-muted gap-1"
        >
          {(
            [
              { id: "queue", label: "Follow-ups", icon: Clock },
              { id: "logs", label: "Activity logs", icon: History },
              { id: "scripts", label: "Script library", icon: MessageSquareText },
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
                className={`flex-1 sm:flex-none min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-[7px] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? "bg-card text-foreground border border-border/80 shadow-[var(--shadow-card)]"
                    : "text-muted-foreground border border-transparent hover:text-foreground"
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    active ? "text-primary" : ""
                  }`}
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* SECTION 1: FOLLOW-UPS QUEUE */}
      {sectionTab === "queue" && (
        <div className="space-y-3.5 sm:space-y-4">
          {/* Tinted Clickable KPI Filter Cards (real app categories only) */}
          <section
            aria-label="Follow-up categories"
            className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(145px,1fr))] gap-2 sm:gap-2.5"
          >
            {canViewFinancials && (
              <FollowUpKpiTile
                tone="blue"
                label="Pending dues"
                value={pendingMembers.length}
                icon={Wallet}
                active={activeTab === "pending"}
                onClick={() => {
                  setActiveTab((prev) =>
                    prev === "pending" ? "all" : "pending"
                  );
                  setCurrentPage(1);
                }}
              />
            )}
            <FollowUpKpiTile
              tone="amber"
              label="Expiring soon"
              value={expiringMembers.length}
              icon={Calendar}
              active={activeTab === "expiring"}
              onClick={() => {
                setActiveTab((prev) =>
                  prev === "expiring" ? "all" : "expiring"
                );
                setCurrentPage(1);
              }}
            />
            <FollowUpKpiTile
              tone="red"
              label="Expired"
              value={overdueMembers.length}
              icon={XCircle}
              active={activeTab === "overdue"}
              onClick={() => {
                setActiveTab((prev) =>
                  prev === "overdue" ? "all" : "overdue"
                );
                setCurrentPage(1);
              }}
            />
            {showTrialCard && (
              <FollowUpKpiTile
                tone="purple"
                label="Trial ending"
                value={trialEndingMembers.length}
                icon={Hourglass}
                active={activeTab === "trial_ending"}
                onClick={() => {
                  setActiveTab((prev) =>
                    prev === "trial_ending" ? "all" : "trial_ending"
                  );
                  setCurrentPage(1);
                }}
              />
            )}
            {promisedMembers.length > 0 && (
              <FollowUpKpiTile
                tone="green"
                label="Promised"
                value={promisedMembers.length}
                icon={CheckCircle2}
                active={activeTab === "promised"}
                onClick={() => {
                  setActiveTab((prev) =>
                    prev === "promised" ? "all" : "promised"
                  );
                  setCurrentPage(1);
                }}
              />
            )}
          </section>

          {/* Search + Filters button + Desktop-only Grid/List switcher */}
          <div className="space-y-2">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_auto_auto] gap-2 items-center">
              <label className="relative min-w-0 block">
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
                  placeholder="Search by name or phone"
                  aria-label="Search follow-ups"
                  className="w-full h-[44px] pl-9 pr-8 rounded-[10px] bg-card border border-border-strong text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setCurrentPage(1);
                    }}
                    aria-label="Clear search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </label>

              <button
                type="button"
                aria-expanded={filtersOpen}
                onClick={() => setFiltersOpen((prev) => !prev)}
                className={`h-[44px] px-3.5 rounded-[10px] border text-[13px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  filtersOpen || hasSecondaryFilters
                    ? "border-primary/50 bg-accent text-foreground"
                    : "border-border-strong bg-card hover:bg-hover text-foreground"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>Filters</span>
                {hasSecondaryFilters && (
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-primary shrink-0"
                  />
                )}
              </button>

              {/* Desktop-only Grid / List switcher */}
              <div
                role="group"
                aria-label="View layout"
                className="hidden lg:inline-flex h-[44px] p-1 rounded-[10px] border border-border-strong bg-card items-center gap-0.5"
              >
                <button
                  type="button"
                  aria-pressed={viewMode === "grid"}
                  onClick={() => setViewMode("grid")}
                  title="Grid view"
                  aria-label="Grid view"
                  className={`h-full px-2.5 rounded-[7px] inline-flex items-center gap-1 text-xs font-semibold cursor-pointer transition-colors ${
                    viewMode === "grid"
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Grid</span>
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === "list"}
                  onClick={() => setViewMode("list")}
                  title="List view"
                  aria-label="List view"
                  className={`h-full px-2.5 rounded-[7px] inline-flex items-center gap-1 text-xs font-semibold cursor-pointer transition-colors ${
                    viewMode === "list"
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>List</span>
                </button>
              </div>
            </div>

            {/* Expandable Filter Controls */}
            {filtersOpen && (
              <div className="rounded-[12px] border border-border bg-card p-3 shadow-[var(--shadow-card)] flex flex-wrap items-center gap-2">
                <div className="w-full sm:w-[165px]">
                  <select
                    value={activeTab}
                    onChange={(e) => {
                      setActiveTab(e.target.value as CategoryTab);
                      setCurrentPage(1);
                    }}
                    aria-label="Filter by category"
                    className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                  >
                    <option value="all" className="bg-popover text-popover-foreground">All follow-ups</option>
                    {canViewFinancials && (
                      <option value="pending" className="bg-popover text-popover-foreground">Pending dues</option>
                    )}
                    <option value="expiring" className="bg-popover text-popover-foreground">Expiring soon</option>
                    <option value="overdue" className="bg-popover text-popover-foreground">Expired</option>
                    {showTrialCard && (
                      <option value="trial_ending" className="bg-popover text-popover-foreground">Trial ending</option>
                    )}
                    {promisedMembers.length > 0 && (
                      <option value="promised" className="bg-popover text-popover-foreground">Promised</option>
                    )}
                  </select>
                </div>

                {visiblePlans.length > 0 && (
                  <div className="w-full sm:w-[165px]">
                    <select
                      value={selectedPlanId}
                      onChange={(e) => {
                        setSelectedPlanId(e.target.value);
                        setCurrentPage(1);
                      }}
                      aria-label="Filter by plan"
                      className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                    >
                      <option value="all" className="bg-popover text-popover-foreground">All plans</option>
                      {visiblePlans.map((p) => (
                        <option key={p.id} value={p.id} className="bg-popover text-popover-foreground">
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="w-full sm:w-[175px]">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortOption)}
                    aria-label="Sort follow-ups"
                    className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                  >
                    <option value="urgency" className="bg-popover text-popover-foreground">Sort: Priority</option>
                    {canViewFinancials && (
                      <option value="balance" className="bg-popover text-popover-foreground">Sort: Highest dues</option>
                    )}
                    <option value="name" className="bg-popover text-popover-foreground">Sort: Name A–Z</option>
                  </select>
                </div>

                {isMultiBranch && (
                  <div className="w-full sm:w-[170px]">
                    <select
                      value={selectedBranchId}
                      onChange={(e) => handleBranchFilterChange(e.target.value)}
                      aria-label="Filter by branch"
                      className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                    >
                      {canSelectAllBranches && (
                        <option value="all" className="bg-popover text-popover-foreground">All branches</option>
                      )}
                      {branches.map((b) => (
                        <option key={b.id} value={b.id} className="bg-popover text-popover-foreground">
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setSectionTab("logs")}
                  className="h-[38px] px-3 rounded-lg border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer ml-auto"
                >
                  <History className="w-3.5 h-3.5 shrink-0" />
                  <span>Activity logs</span>
                </button>
              </div>
            )}
          </div>

          {/* Queue Section */}
          <section className="space-y-2.5">
            {/* Queue Header: category · count + Reset button */}
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground truncate">
                {categorySectionTitle}{" "}
                <span className="text-muted-foreground font-semibold tabular-nums">
                  · {filteredAndSorted.length}
                </span>
              </h2>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (hasAnyActiveFilter) {
                      setActiveTab("all");
                      setSelectedPlanId("all");
                      setSortBy("urgency");
                      setFiltersOpen(false);
                      if (canSelectAllBranches && selectedBranchId !== "all") {
                        handleBranchFilterChange("all");
                      }
                      setSearchQuery("");
                      setCurrentPage(1);
                    } else {
                      setSectionTab("logs");
                    }
                  }}
                  className={`text-[12.5px] font-semibold hover:underline cursor-pointer whitespace-nowrap ${
                    hasAnyActiveFilter
                      ? "text-warning-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {hasAnyActiveFilter ? "Reset" : "Activity logs"}
                </button>
              </div>
            </div>

            {paginatedMembers.length === 0 && balancesUnavailable ? (
              <div
                role="status"
                className="rounded-[14px] border border-warning-border bg-warning-bg px-4 py-5 text-xs font-semibold text-warning-foreground text-center"
              >
                Payment follow-ups are unavailable. Refresh to retry.
              </div>
            ) : paginatedMembers.length === 0 ? (
              <div className="rounded-[14px] border border-border bg-card p-3 sm:p-4 shadow-[var(--shadow-card)]">
                <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-7 text-center space-y-1">
                  <CheckCircle2 className="w-6 h-6 text-success-foreground mx-auto mb-1" />
                  <p className="text-[13.5px] font-semibold text-foreground">
                    {branchMembers.length > 0
                      ? "No matching members"
                      : "No follow-ups required"}
                  </p>
                  <p className="text-[12.5px] text-muted-foreground">
                    {branchMembers.length > 0
                      ? "Try clearing filters or changing your search."
                      : "Members needing renewal or fee follow-up will appear here."}
                  </p>
                </div>
              </div>
            ) : (
              <>
                {/* Unified Compact Grid Cards (mobile & tablet always; desktop when viewMode === 'grid') */}
                <div
                  className={`grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 items-start ${
                    viewMode === "list" ? "lg:hidden" : ""
                  }`}
                >
                  {paginatedMembers.map((member) => {
                    const isOpen = expandedMemberId === member.id;
                    const cleanPhone = (member.phone || "").replace(/\D/g, "");
                    const hasPhone = cleanPhone.length >= 7;
                    const activeState =
                      optimisticStates[member.id] || member.followUpState;
                    const localStatus = followUpStatuses[member.id];
                    const logCount = activityCountByMemberId.get(member.id) || 0;

                    const hasUnconfirmedBalance =
                      canViewFinancials &&
                      !balancesUnavailable &&
                      (member.isBalanceKnown === false ||
                        Boolean(member.hasUnknownBalanceContract));

                    const isDuePrimary =
                      canViewFinancials &&
                      member.isBalanceKnown !== false &&
                      member.dueAmount > 0;

                    const accentBorderClass = isDuePrimary
                      ? "border-l-[var(--info)]"
                      : member.isOverdue
                      ? "border-l-[var(--destructive)]"
                      : member.isTrialEnding
                      ? "border-l-[var(--chart-4)]"
                      : member.isExpiring
                      ? "border-l-[var(--warning)]"
                      : "border-l-[var(--success)]";

                    const avatarToneClass = isDuePrimary
                      ? "bg-info-bg text-info-foreground border-info-border"
                      : member.isOverdue
                      ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                      : member.isExpiring || member.isTrialEnding
                      ? "bg-warning-bg text-warning-foreground border-warning-border"
                      : "bg-success-bg text-success-foreground border-success-border";

                    const statusLabel = member.isTrialEnding
                      ? "Trial"
                      : member.isOverdue
                      ? "Expired"
                      : member.isExpiring
                      ? "Expiring"
                      : activeState?.status === "promised"
                      ? "Promised"
                      : "Active";

                    const statusBadgeClass = member.isOverdue
                      ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                      : member.isTrialEnding
                      ? "bg-[color-mix(in_srgb,var(--chart-4)_12%,var(--card))] text-[var(--chart-4)] border-[color-mix(in_srgb,var(--chart-4)_32%,var(--border))]"
                      : member.isExpiring
                      ? "bg-warning-bg text-warning-foreground border-warning-border"
                      : activeState?.status === "promised"
                      ? "bg-info-bg text-info-foreground border-info-border"
                      : "bg-success-bg text-success-foreground border-success-border";

                    const rightMetricText = isDuePrimary
                      ? `₹${member.dueAmount.toLocaleString("en-IN")}`
                      : member.formattedEndDate;

                    const rightMetricClass = isDuePrimary
                      ? "text-[14px] text-info-foreground"
                      : member.isOverdue
                      ? "text-[12.5px] text-destructive-foreground"
                      : member.isExpiring
                      ? "text-[12.5px] text-warning-foreground"
                      : "text-[12.5px] text-muted-foreground";

                    const noteLine = dbPersistenceReady
                      ? activeState?.lastNote ||
                        (activeState?.lastOutcome
                          ? `${normalizeChannelLabel(
                              activeState.lastChannel || "call"
                            )} · ${activeState.lastOutcome}`
                          : "No follow-up logged yet")
                      : localStatus
                      ? `Note: ${localStatus}`
                      : "No follow-up logged yet";

                    return (
                      <article
                        key={member.id}
                        className={`min-w-0 rounded-[12px] border border-border border-l-[3px] ${accentBorderClass} bg-card p-[11px] sm:p-3 shadow-[var(--shadow-card)] flex flex-col gap-2`}
                      >
                        {/* Compact Header: Avatar + Name/Plan + Right Stack (Amount/Date over Status Badge) + Chevron + Profile Link */}
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMemberId((prev) =>
                                prev === member.id ? null : member.id
                              )
                            }
                            aria-expanded={isOpen}
                            aria-controls={`fdetails-${member.id}`}
                            className="flex-1 min-w-0 flex items-center gap-2.5 text-left rounded-lg cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <span
                              aria-hidden="true"
                              className={`w-9 h-9 rounded-[10px] border text-[11.5px] font-bold flex items-center justify-center shrink-0 ${avatarToneClass}`}
                            >
                              {getInitials(member.fullName)}
                            </span>

                            <span className="flex-1 min-w-0 flex flex-col gap-0.5">
                              <span className="text-[13.5px] sm:text-[14px] font-semibold text-foreground leading-tight truncate">
                                {member.fullName}
                              </span>
                              <span className="text-[12px] text-muted-foreground leading-tight truncate">
                                {member.planName}
                                {isMultiBranch && member.branchName
                                  ? ` · ${member.branchName}`
                                  : ""}
                              </span>
                            </span>

                            <span className="flex flex-col items-end justify-center gap-[3px] shrink-0">
                              <span
                                className={`font-bold leading-none tabular-nums whitespace-nowrap ${rightMetricClass}`}
                              >
                                {rightMetricText}
                              </span>
                              {hasUnconfirmedBalance && (
                                <span className="text-[10px] font-medium leading-none text-warning-foreground whitespace-nowrap">
                                  {isDuePrimary
                                    ? "+ unconfirmed balance"
                                    : "Balance not recorded"}
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center h-[19px] px-1.5 rounded-[5px] border text-[10px] font-semibold leading-none whitespace-nowrap ${statusBadgeClass}`}
                              >
                                {statusLabel}
                              </span>
                            </span>

                            <ChevronDown
                              aria-hidden="true"
                              className={`w-3.5 h-3.5 text-muted-foreground shrink-0 transition-transform duration-150 motion-reduce:transition-none ${
                                isOpen ? "rotate-180 text-foreground" : ""
                              }`}
                            />
                          </button>

                          <Link
                            href={`/app/${gymId}/members/${member.id}`}
                            aria-label={`View profile for ${member.fullName}`}
                            title="View profile"
                            className="w-7 h-7 rounded-[7px] border border-border bg-muted/70 text-muted-foreground hover:text-primary hover:border-primary/40 hover:bg-accent inline-flex items-center justify-center shrink-0 transition-colors"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </Link>
                        </div>

                        {/* Expandable Details */}
                        {isOpen && (
                          <div
                            id={`fdetails-${member.id}`}
                            className="flex flex-col gap-2"
                          >
                            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-divider">
                              <div className="min-w-0">
                                <span className="block text-[10.5px] text-muted-foreground truncate">
                                  Phone
                                </span>
                                {hasPhone ? (
                                  <a
                                    href={`tel:${cleanPhone}`}
                                    onClick={() =>
                                      void recordInitiatedTouch(member, "call")
                                    }
                                    className="block text-[12px] font-semibold text-foreground hover:text-primary hover:underline truncate tabular-nums"
                                  >
                                    {member.phone}
                                  </a>
                                ) : (
                                  <span className="block text-[12px] text-muted-foreground">
                                    —
                                  </span>
                                )}
                              </div>

                              <div className="min-w-0">
                                <span className="block text-[10.5px] text-muted-foreground truncate">
                                  {member.isOverdue ? "Expired" : "Expiry"}
                                </span>
                                <span className="block text-[12px] font-semibold text-foreground truncate tabular-nums">
                                  {member.formattedEndDate}
                                </span>
                              </div>

                              <div className="min-w-0">
                                <span className="block text-[10.5px] text-muted-foreground truncate">
                                  Contact history
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLogMemberFilterId(member.id);
                                    setSectionTab("logs");
                                  }}
                                  className="block text-[12px] font-semibold text-foreground hover:text-primary hover:underline truncate tabular-nums cursor-pointer"
                                >
                                  {logCount} {logCount === 1 ? "log" : "logs"}
                                </button>
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <p
                                className="flex-1 min-w-0 text-[12px] text-muted-foreground truncate"
                                title={noteLine}
                              >
                                {noteLine}
                              </p>
                              <div className="flex items-center gap-2.5 shrink-0">
                                {canRecordPayments && member.dueAmount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => openPaymentModal(member)}
                                    className="text-[11.5px] font-semibold text-primary hover:underline cursor-pointer whitespace-nowrap"
                                  >
                                    Record payment
                                  </button>
                                )}
                                {canManageMembers && (
                                  <button
                                    type="button"
                                    onClick={() => setRenewMember(member)}
                                    className="text-[11.5px] font-semibold text-muted-foreground hover:text-foreground hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  >
                                    <RefreshCw className="w-3 h-3" />
                                    <span>Renew</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* 3-Column Bottom Action Bar: Call | WhatsApp | Log */}
                        <div className="grid grid-cols-3 gap-2">
                          {hasPhone ? (
                            <a
                              href={`tel:${cleanPhone}`}
                              onClick={() =>
                                void recordInitiatedTouch(member, "call")
                              }
                              className="h-[32px] px-2 rounded-[8px] border border-info-border bg-info-bg text-info-foreground text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap"
                            >
                              <Phone className="w-3.5 h-3.5 shrink-0" />
                              <span>Call</span>
                            </a>
                          ) : (
                            <span className="h-[32px] px-2 rounded-[8px] border border-border bg-muted text-muted-foreground text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 opacity-60 whitespace-nowrap">
                              <Phone className="w-3.5 h-3.5 shrink-0" />
                              <span>Call</span>
                            </span>
                          )}

                          <button
                            type="button"
                            disabled={!hasPhone}
                            onClick={() => handleWhatsApp(member)}
                            className="h-[32px] px-2 rounded-[8px] border border-success-border bg-success-bg text-success-foreground text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                            <span>WhatsApp</span>
                          </button>

                          {canManageMembers ? (
                            <button
                              type="button"
                              onClick={() => openLogDialog(member, "Call")}
                              className="h-[32px] px-2 rounded-[8px] border border-border-strong bg-card hover:bg-hover text-foreground text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <FileEdit className="w-3.5 h-3.5 shrink-0" />
                              <span>Log</span>
                            </button>
                          ) : (
                            <Link
                              href={`/app/${gymId}/members/${member.id}`}
                              className="h-[32px] px-2 rounded-[8px] border border-border-strong bg-card hover:bg-hover text-foreground text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                            >
                              <span>Profile</span>
                            </Link>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>

                {/* Desktop List View (lg+ only when viewMode === 'list') */}
                {viewMode === "list" && (
                  <div className="hidden lg:block rounded-[14px] border border-border bg-card shadow-[var(--shadow-card)] overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted/70 text-muted-foreground font-semibold border-b border-border text-[11px]">
                        <tr>
                          <th className="py-2.5 pl-4 pr-3">Member</th>
                          <th className="py-2.5 px-3">Membership plan</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3">Expiry</th>
                          {canViewFinancials && (
                            <th className="py-2.5 px-3 text-right">
                              Pending dues
                            </th>
                          )}
                          <th className="py-2.5 px-3 text-right">Contact</th>
                          <th className="py-2.5 pr-4 w-8" aria-label="Open" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-divider">
                        {paginatedMembers.map((member) => {
                          const cleanPhone = (member.phone || "").replace(
                            /\D/g,
                            ""
                          );
                          const hasPhone = cleanPhone.length >= 7;
                          const activeState =
                            optimisticStates[member.id] || member.followUpState;
                          const isDuePrimary =
                            canViewFinancials &&
                            member.isBalanceKnown !== false &&
                            member.dueAmount > 0;

                          const avatarToneClass = isDuePrimary
                            ? "bg-info-bg text-info-foreground border-info-border"
                            : member.isOverdue
                            ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                            : member.isExpiring || member.isTrialEnding
                            ? "bg-warning-bg text-warning-foreground border-warning-border"
                            : "bg-success-bg text-success-foreground border-success-border";

                          const statusLabel = member.isTrialEnding
                            ? "Trial"
                            : member.isOverdue
                            ? "Expired"
                            : member.isExpiring
                            ? "Expiring"
                            : activeState?.status === "promised"
                            ? "Promised"
                            : "Active";

                          const statusBadgeClass = member.isOverdue
                            ? "bg-destructive-bg text-destructive-foreground border-destructive-border"
                            : member.isTrialEnding
                            ? "bg-[color-mix(in_srgb,var(--chart-4)_12%,var(--card))] text-[var(--chart-4)] border-[color-mix(in_srgb,var(--chart-4)_32%,var(--border))]"
                            : member.isExpiring
                            ? "bg-warning-bg text-warning-foreground border-warning-border"
                            : activeState?.status === "promised"
                            ? "bg-info-bg text-info-foreground border-info-border"
                            : "bg-success-bg text-success-foreground border-success-border";

                          return (
                            <tr
                              key={member.id}
                              onClick={() =>
                                router.push(`/app/${gymId}/members/${member.id}`)
                              }
                              className="hover:bg-hover/60 transition-colors cursor-pointer"
                            >
                              <td className="py-2.5 pl-4 pr-3">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <span
                                    aria-hidden="true"
                                    className={`w-8 h-8 rounded-[9px] border text-[11px] font-bold flex items-center justify-center shrink-0 ${avatarToneClass}`}
                                  >
                                    {getInitials(member.fullName)}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="text-[13px] font-semibold text-foreground truncate">
                                      {member.fullName}
                                    </div>
                                    {isMultiBranch && member.branchName && (
                                      <div className="text-[11px] text-muted-foreground truncate">
                                        {member.branchName}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>

                              <td className="py-2.5 px-3 text-foreground truncate max-w-[180px]">
                                {member.planName}
                              </td>

                              <td className="py-2.5 px-3">
                                <span
                                  className={`inline-flex items-center h-[21px] px-2 rounded-full border text-[11px] font-semibold whitespace-nowrap ${statusBadgeClass}`}
                                >
                                  {statusLabel}
                                </span>
                              </td>

                              <td
                                className={`py-2.5 px-3 whitespace-nowrap tabular-nums ${
                                  member.isOverdue
                                    ? "text-destructive-foreground font-semibold"
                                    : member.isExpiring
                                    ? "text-warning-foreground font-semibold"
                                    : "text-muted-foreground"
                                }`}
                              >
                                {member.formattedEndDate}
                              </td>

                              {canViewFinancials && (
                                <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums">
                                  {balancesUnavailable ? (
                                    <span className="text-muted-foreground">
                                      —
                                    </span>
                                  ) : member.isBalanceKnown !== false &&
                                    member.dueAmount > 0 ? (
                                    <div className="inline-flex flex-col items-end gap-0.5">
                                      <span className="font-bold text-[13.5px] text-info-foreground">
                                        ₹
                                        {member.dueAmount.toLocaleString("en-IN")}
                                      </span>
                                      {member.hasUnknownBalanceContract && (
                                        <span className="text-[10.5px] font-medium text-warning-foreground">
                                          + unconfirmed balance
                                        </span>
                                      )}
                                    </div>
                                  ) : member.isBalanceKnown === false ||
                                    member.hasUnknownBalanceContract ? (
                                    <span className="text-[12px] font-medium text-warning-foreground">
                                      Not recorded
                                    </span>
                                  ) : (
                                    <span className="text-muted-foreground">
                                      ₹0
                                    </span>
                                  )}
                                </td>
                              )}

                              <td
                                className="py-2.5 px-3 text-right"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {hasPhone ? (
                                    <a
                                      href={`tel:${cleanPhone}`}
                                      onClick={() =>
                                        void recordInitiatedTouch(
                                          member,
                                          "call"
                                        )
                                      }
                                      aria-label={`Call ${member.fullName}`}
                                      title={`Call ${member.fullName}`}
                                      className="w-8 h-8 rounded-[8px] border border-info-border bg-info-bg text-info-foreground inline-flex items-center justify-center hover:opacity-90"
                                    >
                                      <Phone className="w-3.5 h-3.5" />
                                    </a>
                                  ) : (
                                    <span className="w-8 h-8 rounded-[8px] border border-border bg-muted text-muted-foreground inline-flex items-center justify-center opacity-50">
                                      <Phone className="w-3.5 h-3.5" />
                                    </span>
                                  )}

                                  <button
                                    type="button"
                                    disabled={!hasPhone}
                                    onClick={() => handleWhatsApp(member)}
                                    aria-label={`WhatsApp ${member.fullName}`}
                                    title={`WhatsApp ${member.fullName}`}
                                    className="w-8 h-8 rounded-[8px] border border-success-border bg-success-bg text-success-foreground inline-flex items-center justify-center hover:opacity-90 cursor-pointer disabled:opacity-50"
                                  >
                                    <WhatsAppIcon className="w-3.5 h-3.5" />
                                  </button>

                                  {canManageMembers && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        openLogDialog(member, "Call")
                                      }
                                      aria-label={`Log contact for ${member.fullName}`}
                                      title="Log contact"
                                      className="w-8 h-8 rounded-[8px] border border-border-strong bg-card hover:bg-hover text-foreground inline-flex items-center justify-center cursor-pointer"
                                    >
                                      <FileEdit className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>

                              <td className="py-2.5 pr-4 text-right text-muted-foreground">
                                <ChevronRight className="w-4 h-4 ml-auto" />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}

            <p className="text-[11px] text-muted-foreground">
              A member may appear under multiple follow-up reasons; category KPI
              counts can overlap.
            </p>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-divider text-xs text-muted-foreground">
                <span className="tabular-nums">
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
                  <div className="w-[74px] shrink-0">
                    <select
                      value={String(rowsPerPage)}
                      onChange={(e) => {
                        setRowsPerPage(Number(e.target.value));
                        setCurrentPage(1);
                      }}
                      aria-label="Rows per page"
                      className="w-full h-8 px-2 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                    >
                      <option value="12" className="bg-popover text-popover-foreground">12</option>
                      <option value="24" className="bg-popover text-popover-foreground">24</option>
                      <option value="48" className="bg-popover text-popover-foreground">48</option>
                    </select>
                  </div>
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

            <div className="w-full sm:w-[155px] shrink-0">
              <select
                value={logChannelFilter}
                onChange={(e) =>
                  setLogChannelFilter(e.target.value as "all" | LogChannel)
                }
                aria-label="Filter communication channel"
                className="w-full h-[38px] px-2.5 rounded-[10px] border border-input bg-input-bg text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
              >
                <option value="all" className="bg-popover text-popover-foreground">All channels</option>
                <option value="Call" className="bg-popover text-popover-foreground">Calls</option>
                <option value="WhatsApp" className="bg-popover text-popover-foreground">WhatsApp</option>
                <option value="Desk" className="bg-popover text-popover-foreground">Desk</option>
                <option value="Promise" className="bg-popover text-popover-foreground">Promises</option>
              </select>
            </div>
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
        <div className="space-y-4">
          {/* Clean libraryPage()-style header: ← Follow-ups + Script library heading & subtitle */}
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setSectionTab("queue")}
              className="inline-flex items-center gap-1 min-h-[34px] text-[13px] font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Follow-ups</span>
            </button>

            <div className="flex flex-wrap items-start sm:items-end justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <h2 className="text-xl sm:text-2xl font-bold tracking-[-0.025em] text-foreground leading-tight">
                  Script library
                </h2>
                <p className="text-[13px] text-muted-foreground leading-relaxed">
                  {dbPersistenceReady
                    ? `Shared WhatsApp reminder templates for ${gymName}. Each link uses the selected member’s details.`
                    : `WhatsApp reminder templates for ${gymName} (saved in this browser). Each link uses the selected member’s details.`}
                </p>
              </div>

              {canCustomizeScripts && (
                <button
                  type="button"
                  onClick={openCreateScriptDialog}
                  className="min-h-[40px] px-3.5 rounded-[9px] bg-primary hover:bg-primary-hover text-primary-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap shadow-[var(--shadow-card)]"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>New script</span>
                </button>
              )}
            </div>
          </div>

          {/* Search & Category filter row (preserves existing handlers) */}
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-2 items-center">
            <label className="relative min-w-0 block">
              <Search
                className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={scriptSearch}
                onChange={(e) => setScriptSearch(e.target.value)}
                placeholder="Search message scripts..."
                aria-label="Search message scripts"
                className="w-full h-[42px] pl-9 pr-8 rounded-[10px] bg-card border border-border-strong text-[13px] text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {scriptSearch && (
                <button
                  type="button"
                  onClick={() => setScriptSearch("")}
                  aria-label="Clear script search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </label>

            <div className="w-full sm:w-[180px] shrink-0">
              <select
                value={scriptCategoryFilter}
                onChange={(e) =>
                  setScriptCategoryFilter(
                    e.target.value as "all" | FollowUpScriptCategory
                  )
                }
                aria-label="Filter scripts by category"
                className="w-full h-10 px-3 rounded-[10px] border border-input bg-input-bg text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
              >
                <option value="all" className="bg-popover text-popover-foreground">All categories</option>
                {Object.entries(SCRIPT_CATEGORY_LABELS).map(([val, label]) => (
                  <option key={val} value={val} className="bg-popover text-popover-foreground">
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Responsive 2-column numbered script cards matching libraryPage() */}
          {filteredScripts.length === 0 ? (
            <div className="rounded-[14px] border border-border bg-card p-3 sm:p-4 shadow-[var(--shadow-card)]">
              <div className="rounded-xl border border-dashed border-border bg-card-elevated/60 px-4 py-7 text-center space-y-1">
                <p className="text-[13.5px] font-semibold text-foreground">
                  No scripts match your filters
                </p>
                <p className="text-[12.5px] text-muted-foreground">
                  Try clearing your search or category filter.
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredScripts.map((script, idx) => {
                const renderedSample = interpolateMemberScript(
                  script.template,
                  getScriptPreviewSample(script.key)
                );
                const indexLabel = String(idx + 1).padStart(2, "0");

                return (
                  <article
                    key={script.key}
                    className="rounded-[14px] border border-border bg-card p-4 sm:p-[18px] shadow-[var(--shadow-card)] flex flex-col justify-between gap-3.5 transition-colors hover:border-border-strong"
                  >
                    <div className="space-y-2.5 min-w-0">
                      <div className="flex items-start justify-between gap-2.5">
                        <h3 className="text-[15.5px] sm:text-[16px] font-bold tracking-[-0.015em] text-foreground leading-snug break-words min-w-0">
                          <span className="text-primary font-bold tabular-nums mr-1.5">
                            {indexLabel}
                          </span>
                          {script.title}
                        </h3>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-muted text-muted-foreground border border-border shrink-0 whitespace-nowrap">
                          {script.categoryLabel}
                        </span>
                      </div>

                      <p className="text-[14px] leading-[1.65] text-text-secondary whitespace-pre-line break-words">
                        {renderedSample}
                      </p>
                    </div>

                    <div className="pt-3 border-t border-divider flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPreviewScriptKey(script.key)}
                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                        <span>Preview</span>
                      </button>
                      {canCustomizeScripts && (
                        <button
                          type="button"
                          onClick={() => openEditScriptDialog(script)}
                          className="flex-1 min-h-[38px] px-3 py-1.5 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-foreground text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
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
                            title={`Archive ${script.title}`}
                            className="min-h-[38px] w-[38px] rounded-[9px] border border-border-strong bg-card hover:bg-hover text-muted-foreground hover:text-destructive-foreground inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                          >
                            <Archive className="w-3.5 h-3.5 shrink-0" />
                          </button>
                        )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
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
          className="space-y-4 text-sm"
        >
          {logError && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-destructive-bg border border-destructive-border text-destructive-foreground text-xs font-medium"
            >
              {logError}
            </div>
          )}

          <FormField label="Channel" htmlFor="fu-channel">
            <select
              id="fu-channel"
              value={logChannel}
              onChange={(e) => setLogChannel(e.target.value as LogChannel)}
              aria-label="Channel"
              className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
            >
              <option value="Call" className="bg-popover text-popover-foreground">Call</option>
              <option value="WhatsApp" className="bg-popover text-popover-foreground">WhatsApp</option>
              <option value="Desk" className="bg-popover text-popover-foreground">Front desk</option>
              <option value="Promise" className="bg-popover text-popover-foreground">Promise-to-pay date</option>
            </select>
          </FormField>

          {logChannel === "Promise" ? (
            <div className="space-y-3">
              <FormField label="Promised payment date" htmlFor="fu-promise-date" required>
                <input
                  id="fu-promise-date"
                  type="date"
                  required
                  min={todayStr}
                  value={promiseDateInput}
                  onChange={(e) => setPromiseDateInput(e.target.value)}
                  aria-label="Promised payment date"
                  className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
                />
              </FormField>
              {canViewFinancials && (
                <FormField
                  label="Promised amount (₹)"
                  htmlFor="fu-promise-amount"
                  optional
                >
                  <div className="relative flex items-center">
                    <span className="pointer-events-none absolute left-3 text-sm font-medium text-muted-foreground">₹</span>
                    <input
                      id="fu-promise-amount"
                      type="number"
                      step="any"
                      inputMode="decimal"
                      min={0}
                      value={promiseAmountInput}
                      onChange={(e) => setPromiseAmountInput(e.target.value)}
                      placeholder="1500"
                      className="w-full h-11 md:h-10 pl-7 pr-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground tabular-nums focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
                    />
                  </div>
                </FormField>
              )}
              <p className="text-xs text-muted-foreground">
                Recording a promise schedules a reminder only and does not
                create a payment transaction.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <FormField label="Outcome" htmlFor="fu-outcome">
                <select
                  id="fu-outcome"
                  value={logOutcome}
                  onChange={(e) => setLogOutcome(e.target.value)}
                  aria-label="Outcome"
                  className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
                >
                  <option value="Spoke to member" className="bg-popover text-popover-foreground">Spoke to member</option>
                  <option value="Sent reminder" className="bg-popover text-popover-foreground">Sent reminder</option>
                  <option value="No answer" className="bg-popover text-popover-foreground">No answer</option>
                  <option value="Busy / call later" className="bg-popover text-popover-foreground">Busy / call later</option>
                  <option value="Confirmed renewal" className="bg-popover text-popover-foreground">Confirmed renewal</option>
                </select>
              </FormField>
              <FormField
                label="Next follow-up date"
                htmlFor="fu-next-date"
                optional
              >
                <input
                  id="fu-next-date"
                  type="date"
                  min={todayStr}
                  value={nextFollowUpDateInput}
                  onChange={(e) => setNextFollowUpDateInput(e.target.value)}
                  aria-label="Next follow-up date"
                  className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground dark:[color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring"
                />
              </FormField>
            </div>
          )}

          <div>
            <label
              htmlFor="fu-note"
              className="block text-sm font-medium text-foreground mb-1.5"
            >
              Notes{" "}
              <span className="text-xs font-normal text-muted-foreground">
                (optional)
              </span>
            </label>
            <textarea
              id="fu-note"
              rows={2}
              maxLength={500}
              value={logNote}
              onChange={(e) => setLogNote(e.target.value)}
              placeholder="Short note for front desk"
              className="w-full p-2.5 rounded-lg border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70"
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
          className="space-y-4 text-sm"
        >
          {scriptError && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-destructive-bg border border-destructive-border text-destructive-foreground text-xs font-medium"
            >
              {scriptError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor="script-title"
                className="block text-sm font-medium text-foreground mb-1.5"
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
                className="w-full min-h-[40px] px-3 rounded-lg border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70"
              />
            </div>

            <FormField label="Category" htmlFor="script-category">
              <select
                id="script-category"
                value={draftCategory}
                onChange={(e) =>
                  setDraftCategory(e.target.value as FollowUpScriptCategory)
                }
                aria-label="Category"
                className="w-full h-11 md:h-10 px-3 rounded-[10px] border border-input bg-input-bg text-[16px] md:text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring/20 focus:border-ring cursor-pointer"
              >
                {Object.entries(SCRIPT_CATEGORY_LABELS).map(([val, label]) => (
                  <option key={val} value={val} className="bg-popover text-popover-foreground">
                    {label}
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          <div>
            <label
              htmlFor="script-body"
              className="block text-sm font-medium text-foreground mb-1.5"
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
              className="w-full p-2.5 rounded-lg border border-input bg-input-bg text-base md:text-sm font-normal text-foreground placeholder:font-normal placeholder:text-muted-foreground/70"
            />
            {!templateValidation.valid && draftTemplate.trim() && (
              <p className="text-xs font-medium text-destructive-foreground mt-1">
                {templateValidation.error}
              </p>
            )}
            <p className="text-xs text-muted-foreground mt-1">
              Supported:{" "}
              {SUPPORTED_SCRIPT_VARIABLES.map((v) => `{${v}}`).join(", ")}
            </p>
          </div>

          <div className="rounded-lg border border-border bg-muted p-3 space-y-1">
            <span className="block text-sm font-semibold text-foreground">
              Message preview
            </span>
            <p className="text-sm font-normal text-foreground break-words">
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
