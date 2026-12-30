import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import {
  DashboardViewClient,
  type AttendanceTrendPoint,
  type BranchPerformanceItem,
  type FinancialChartPoint,
  type FinancialDailyPoint,
  type MembersOverviewSegment,
  type NeedsAttentionSummary,
  type RecentActivityItem,
} from "@/components/dashboard/dashboard-view-client";
import { getTodayIST } from "@/lib/utils";
import { filterCountableExpenses } from "@/lib/expenses/expense-analytics";
import {
  canRunQuickMigration,
  getQuickMigrationAuthorizedBranches,
} from "@/lib/auth/migration-access";
import {
  classifyMembershipLifecycle,
  computeMembershipFinancials,
  roundMoney,
} from "@/lib/utils/membership-dues";
import {
  deduplicateById,
  sumNetConfirmedCollections,
  sumVerifiedPaymentsForDues,
  summarizeOperationalSnapshot,
} from "@/lib/analytics/shared-metrics";
import { fetchAllPaginatedRows, isCompleteRead } from "@/lib/supabase/paginate";

interface PageProps {
  params: Promise<{ gymId: string }>;
  searchParams?: Promise<{ branchId?: string }>;
}

function addDaysIST(baseDateStr: string, days: number): string {
  const d = new Date(baseDateStr + "T00:00:00+05:30");
  d.setDate(d.getDate() + days);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const date = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${date}`;
}

interface RawMembershipItem {
  id: string;
  member_id: string;
  start_date: string;
  end_date: string;
  status: string;
  agreed_fee?: number | string | null;
  is_imported: boolean;
  opening_paid_amount?: number | string | null;
  opening_due_amount?: number | string | null;
  notes?: string | null;
  created_at?: string | null;
  membership_plans: {
    name: string;
    price: number;
    duration_days?: number;
  } | null;
  members: {
    id: string;
    full_name: string;
    phone: string;
    branch_id: string;
    imported_at?: string | null;
    branches?: { name: string } | null;
  } | null;
}

export default async function DashboardPage({ params, searchParams }: PageProps) {
  const [{ gymId }, resolvedSearchParams, cookieStore, authContext] = await Promise.all([
    params,
    searchParams ? searchParams : Promise.resolve({} as { branchId?: string }),
    cookies(),
    params.then(({ gymId: id }) => getAuthorizedActionContext({ gymId: id })),
  ]);

  const capabilities = {
    canManageMembers: hasCapability(authContext.role, "members:manage"),
    canQuickImport: canRunQuickMigration(authContext),
    canRecordPayments: hasCapability(authContext.role, "payments:record"),
    canRecordAttendance: hasCapability(authContext.role, "attendance:record"),
    canManagePlans: hasCapability(authContext.role, "plans:manage"),
    canViewMembers: hasCapability(authContext.role, "members:view"),
    canViewReports: hasCapability(authContext.role, "reports:view"),
    canViewFinancials: hasCapability(authContext.role, "financial:view"),
  };
  // Strictly gate dashboard financial metrics & queries on financial:view
  // (Staff with payments:record keep the Record payment action without receiving financial totals)
  const showFinancials = capabilities.canViewFinancials;

  const cookieBranch = cookieStore.get(`gymapra_branch_${gymId}`)?.value;
  const requestedBranchId =
    resolvedSearchParams.branchId !== undefined
      ? resolvedSearchParams.branchId
      : cookieBranch;

  const supabase = await createClient();

  const branchContext = resolveBranchContext({
    role: authContext.role,
    authorizedBranchIds: authContext.branchIds,
    requestedBranchId,
  });

  const selectedBranchId = branchContext.selectedBranchId;
  const gymBranchIds = branchContext.effectiveBranchIds;
  const isValidBranchFilter = !!selectedBranchId;
  const activeBranchFilterIds =
    isValidBranchFilter && selectedBranchId ? [selectedBranchId] : gymBranchIds;
  const hasBranchScope = activeBranchFilterIds.length > 0;

  const now = new Date();
  const generatedAtIso = now.toISOString();
  const todayStr = getTodayIST();
  const sixtyDaysAgoStr = addDaysIST(todayStr, -60);

  const [currYear, currMonth] = todayStr.split("-").map(Number);
  const currentMonthPrefix = `${currYear}-${String(currMonth).padStart(2, "0")}`;

  const formattedDateIST = new Date(todayStr + "T12:00:00+05:30").toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

  const istHour = parseInt(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      hour12: false,
    }).format(now),
    10
  );
  const greeting =
    istHour < 12 ? "Good morning" : istHour < 17 ? "Good afternoon" : "Good evening";

  // Fail-closed: if user has zero authorized branches, short-circuit without dropping branch filter
  interface RawMemberRow {
    id: string;
    full_name: string;
    branch_id: string;
    status: string;
    created_at: string;
    joining_date?: string | null;
    imported_at?: string | null;
  }

  interface RawAttendance60Row {
    id: string;
    member_id: string;
    branch_id?: string | null;
    check_in_date: string;
  }

  interface RawPaymentRow {
    id: string;
    branch_id?: string | null;
    membership_id?: string | null;
    amount: number | string;
    payment_method: string;
    payment_status: string;
    payment_date: string;
    created_at: string;
  }

  interface RawExpenseRow {
    id: string;
    branch_id?: string | null;
    amount: number | string;
    expense_date: string;
    status?: string | null;
  }

  const emptyPaginated = <T,>() =>
    Promise.resolve({
      data: [] as T[],
      error: null as { message: string } | null,
      truncated: false,
      pagesFetched: 0,
    });

  const allMembersPromise = hasBranchScope
    ? fetchAllPaginatedRows<RawMemberRow>(() =>
        supabase
          .from("members")
          .select(
            "id, full_name, branch_id, status, created_at, joining_date, imported_at"
          )
          .eq("gym_id", gymId)
          .in("branch_id", activeBranchFilterIds)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
      )
    : emptyPaginated<RawMemberRow>();

  const plansPromise = hasBranchScope
    ? supabase
        .from("membership_plans")
        .select("id, name, price, duration_days, branch_id, created_at, branches!inner(gym_id)")
        .eq("branches.gym_id", gymId)
        .eq("is_active", true)
        .in("branch_id", activeBranchFilterIds)
    : Promise.resolve({ data: [], error: null });

  const attendanceCountPromise = hasBranchScope
    ? supabase
        .from("attendance")
        .select("id", { count: "exact", head: true })
        .eq("check_in_date", todayStr)
        .in("branch_id", activeBranchFilterIds)
    : Promise.resolve({ count: 0, error: null });

  const attendance60DaysPromise = hasBranchScope
    ? fetchAllPaginatedRows<RawAttendance60Row>(() =>
        supabase
          .from("attendance")
          .select("id, member_id, branch_id, check_in_date")
          .gte("check_in_date", sixtyDaysAgoStr)
          .in("branch_id", activeBranchFilterIds)
          .order("check_in_date", { ascending: false })
          .order("id", { ascending: true })
      )
    : emptyPaginated<RawAttendance60Row>();

  const membershipsPromise = hasBranchScope
    ? fetchAllPaginatedRows<RawMembershipItem>(() =>
        supabase
          .from("memberships")
          .select(
            "id, member_id, start_date, end_date, status, agreed_fee, is_imported, opening_paid_amount, opening_due_amount, notes, created_at, membership_plans(name, price, duration_days), members(id, full_name, phone, branch_id, imported_at, branches(name))"
          )
          .eq("gym_id", gymId)
          .in("branch_id", activeBranchFilterIds)
          .order("end_date", { ascending: false })
          .order("id", { ascending: true })
      )
    : emptyPaginated<RawMembershipItem>();

  const recentAttendancePromise = hasBranchScope
    ? supabase
        .from("attendance")
        .select(
          "id, check_in_time, check_in_method, member_id, members(id, full_name, branch_id, branches(name))"
        )
        .in("branch_id", activeBranchFilterIds)
        .order("check_in_time", { ascending: false })
        .limit(5)
    : Promise.resolve({ data: [], error: null });

  const recentMembershipsPromise = hasBranchScope
    ? supabase
        .from("memberships")
        .select("id, created_at, status, members(id, full_name), membership_plans(name)")
        .eq("gym_id", gymId)
        .in("branch_id", activeBranchFilterIds)
        .order("created_at", { ascending: false })
        .limit(5)
    : Promise.resolve({ data: [], error: null });

  const buildPaymentsQueries = () => {
    if (!hasBranchScope) {
      return Promise.resolve([
        { data: [] as RawPaymentRow[], error: null, truncated: false, pagesFetched: 0 },
        { data: [], error: null },
        { data: [] as RawExpenseRow[], error: null, truncated: false, pagesFetched: 0 },
      ] as const);
    }

    const paymentsPromise = fetchAllPaginatedRows<RawPaymentRow>(() =>
      supabase
        .from("payments")
        .select(
          "id, branch_id, membership_id, amount, payment_method, payment_status, payment_date, created_at"
        )
        .eq("gym_id", gymId)
        .in("branch_id", activeBranchFilterIds)
        .order("payment_date", { ascending: false })
        .order("id", { ascending: true })
    );

    const recentPaymentsPromise = supabase
      .from("payments")
      .select(
        "id, amount, payment_method, payment_status, created_at, members(id, full_name), branches(name)"
      )
      .eq("gym_id", gymId)
      .in("payment_status", ["paid", "partial"])
      .in("branch_id", activeBranchFilterIds)
      .order("created_at", { ascending: false })
      .limit(5);

    const expensesPromise = fetchAllPaginatedRows<RawExpenseRow>(() =>
      supabase
        .from("expenses")
        .select("id, branch_id, amount, expense_date, status")
        .eq("gym_id", gymId)
        .in("branch_id", activeBranchFilterIds)
        .order("expense_date", { ascending: false })
        .order("id", { ascending: true })
    );

    return Promise.all([paymentsPromise, recentPaymentsPromise, expensesPromise] as const);
  };

  const [
    allMembersRes,
    attendanceCountRes,
    attendance60DaysRes,
    membershipsRes,
    recentAttendanceRes,
    plansRes,
    recentMembershipsRes,
    [paymentsRes, recentPaymentsRes, expensesRes],
  ] = await Promise.all([
    allMembersPromise,
    attendanceCountPromise,
    attendance60DaysPromise,
    membershipsPromise,
    recentAttendancePromise,
    plansPromise,
    recentMembershipsPromise,
    showFinancials
      ? buildPaymentsQueries()
      : Promise.resolve([
          { data: [] as RawPaymentRow[], error: null, truncated: false, pagesFetched: 0 },
          { data: [], error: null },
          { data: [] as RawExpenseRow[], error: null, truncated: false, pagesFetched: 0 },
        ] as const),
  ]);

  const collectionsReady = showFinancials && hasBranchScope && isCompleteRead(paymentsRes);
  const expensesReady = showFinancials && hasBranchScope && isCompleteRead(expensesRes);
  const membershipsReady = hasBranchScope && isCompleteRead(membershipsRes) &&
    membershipsRes.data.every(m => m.members?.branch_id);
  const duesReady = collectionsReady && membershipsReady;

  const queryErrors = [
    allMembersRes.error,
    attendanceCountRes.error,
    attendance60DaysRes.error,
    paymentsRes.error,
    recentPaymentsRes.error,
    expensesRes.error,
    membershipsRes.error,
    plansRes.error,
  ].filter(Boolean);

  const anyTruncated = Boolean(
    allMembersRes.truncated ||
      attendance60DaysRes.truncated ||
      membershipsRes.truncated ||
      paymentsRes.truncated ||
      expensesRes.truncated
  );

  const readWarning =
    queryErrors.length > 0 || (showFinancials && hasBranchScope && (!duesReady || !expensesReady) && !anyTruncated)
      ? "Some dashboard metrics could not be loaded. Try refreshing."
      : anyTruncated
        ? "Some dashboard data is incomplete. The pagination limit was reached."
        : null;

  const loadError = showFinancials && hasBranchScope && (!duesReady || !expensesReady)
    ? [
        readWarning,
        !collectionsReady
          ? "Financial data is unavailable."
          : [
              !duesReady ? "Pending dues are unavailable." : null,
              !expensesReady ? "Expense data is unavailable." : null,
            ]
              .filter(Boolean)
              .join(" "),
      ]
        .filter(Boolean)
        .join(" ")
    : readWarning;

  const gym = authContext.gym;
  const pilotStatus = authContext.trialStatus;
  const branchList = authContext.accessibleBranches;
  const quickImportBranches = getQuickMigrationAuthorizedBranches(authContext);

  const metadataName =
    typeof authContext.user.user_metadata?.full_name === "string"
      ? authContext.user.user_metadata.full_name
      : "";
  const fullName =
    authContext.profile?.full_name ||
    metadataName ||
    authContext.user.email?.split("@")[0] ||
    "Owner";
  const userFirstName = fullName.trim().split(/\s+/)[0] || "Owner";

  const allMembers = deduplicateById(allMembersRes.data || []);
  const operationalSnapshot = summarizeOperationalSnapshot({
    members: allMembers.map((m) => ({
      id: m.id,
      status: m.status,
      branchId: m.branch_id,
    })),
    memberships: deduplicateById(
      (membershipsRes.data || []) as unknown as RawMembershipItem[]
    )
      .filter((m) => {
        const member = m.members;
        if (!member) return false;
        if (!gymBranchIds.includes(member.branch_id)) return false;
        if (isValidBranchFilter && member.branch_id !== selectedBranchId) return false;
        return true;
      })
      .map((m) => ({
        id: m.id,
        memberId: m.member_id,
        planName: m.membership_plans?.name || null,
        planPrice: m.membership_plans?.price ?? null,
        startDate: m.start_date,
        endDate: m.end_date,
        status: m.status,
        branchId: m.members?.branch_id || null,
      })),
    todayIST: todayStr,
  });

  const activeMembersCount = operationalSnapshot.activeMembersCount;
  const totalMembersCount = operationalSnapshot.totalMembers;
  const unassignedCount = operationalSnapshot.unassignedMembers;

  const plansList = plansRes.data || [];
  const plansCount = plansList.length;
  const modalPlans = plansList.map((p) => ({
    id: p.id,
    name: p.name,
    price: Number(p.price || 0),
    durationDays: Number(p.duration_days || 30),
    branchId: (p as { branch_id?: string | null }).branch_id ?? null,
  }));

  const todayCheckIns = attendanceCountRes.count ?? 0;
  const rawMemberships = deduplicateById(
    (membershipsRes.data || []) as unknown as RawMembershipItem[]
  );

  // Authorized payments aggregation (shared cash-basis contract with Reports)
  const allPayments = collectionsReady
    ? deduplicateById(paymentsRes.data).map((p) => ({
        id: p.id,
        branchId: p.branch_id ?? null,
        membershipId: p.membership_id,
        amount: p.amount,
        paymentMethod: p.payment_method,
        paymentStatus: p.payment_status,
        paymentDate: String(p.payment_date).slice(0, 10),
        createdAt: p.created_at,
      }))
    : [];

  const countableExpenses = expensesReady
    ? filterCountableExpenses(
        expensesRes.data.map((e) => ({
          id: e.id,
          branchId: e.branch_id ?? null,
          amount: Number(e.amount),
          expenseDate: String(e.expense_date).slice(0, 10),
          status: e.status ?? null,
        }))
      )
    : [];

  const pendingPaymentApprovalsCount = collectionsReady
    ? allPayments.filter((p) => p.paymentStatus === "pending").length
    : null;

  const todayPayments = collectionsReady
    ? allPayments.filter((p) => p.paymentDate === todayStr)
    : [];

  const todayCollection = collectionsReady
    ? sumNetConfirmedCollections(todayPayments)
    : null;

  const todayUpiCollection = collectionsReady
    ? sumNetConfirmedCollections(
        todayPayments.filter(
          (p) => (p.paymentMethod || "").trim().toLowerCase() === "upi"
        )
      )
    : null;

  const moneyCollectedThisMonth = collectionsReady
    ? sumNetConfirmedCollections(
        allPayments.filter((p) => p.paymentDate.startsWith(currentMonthPrefix))
      )
    : null;

  const { paidByMembership: paymentSumByMembership } = collectionsReady
    ? sumVerifiedPaymentsForDues(allPayments)
    : { paidByMembership: new Map<string, number>() };

  // Deduplicated unique-member Expiring Soon & Pending Dues (aligned with Reports & Members)
  let totalOutstandingDues = 0;
  let unpaidBalancesCount = 0;
  let hasUnknownBalances = false;
  const duesByBranch = new Map<string, number>();
  const bestExpiringByMember = new Map<string, { endDate: string; potentialRenewal: number }>();

  rawMemberships.forEach((m) => {
    const member = m.members;
    if (!member) return;
    if (!gymBranchIds.includes(member.branch_id)) return;
    if (isValidBranchFilter && member.branch_id !== selectedBranchId) return;

    const lifecycle = classifyMembershipLifecycle({
      status: m.status,
      startDate: m.start_date,
      endDate: m.end_date,
      todayIST: todayStr,
    });

    const planPrice = Number(m.membership_plans?.price || 0);
    // Include active, expired, and frozen contracts in dues & unknown-balance tracking (cancelled excluded).
    if (duesReady && m.status !== "cancelled") {
      const paid = paymentSumByMembership.get(m.id) || 0;
      const financials = computeMembershipFinancials({
        isMigrated: m.is_imported,
        agreedFee: m.agreed_fee,
        openingPaidAmount: m.opening_paid_amount,
        openingDueAmount: m.opening_due_amount,
        planPrice: m.membership_plans?.price ?? null,
        verifiedPaymentsTotal: paid,
        memberImportedAt: member.imported_at,
        membershipCreatedAt: m.created_at,
        membershipNotes: m.notes,
      });

      if (!financials.isBalanceKnown) hasUnknownBalances = true;
      if (
        financials.isBalanceKnown &&
        financials.currentDue !== null &&
        financials.currentDue > 0
      ) {
        totalOutstandingDues += financials.currentDue;
        unpaidBalancesCount += 1;
        duesByBranch.set(
          member.branch_id,
          roundMoney((duesByBranch.get(member.branch_id) || 0) + financials.currentDue)
        );
      }
    }

    if (lifecycle.isActiveNow && lifecycle.isExpiringSoon) {
      const effectivePrice =
        m.agreed_fee !== null && m.agreed_fee !== undefined
          ? Number(m.agreed_fee)
          : planPrice;
      const prev = bestExpiringByMember.get(m.member_id);
      if (!prev || m.end_date > prev.endDate) {
        bestExpiringByMember.set(m.member_id, {
          endDate: m.end_date,
          potentialRenewal: effectivePrice,
        });
      }
    }
  });

  const expiringCount = bestExpiringByMember.size;
  const roundedPendingDues = duesReady && (!hasUnknownBalances || unpaidBalancesCount > 0)
    ? roundMoney(totalOutstandingDues)
    : null;
  const roundedExpiringValue = showFinancials && membershipsReady
    ? roundMoney(
        Array.from(bestExpiringByMember.values()).reduce(
          (sum, entry) => sum + entry.potentialRenewal,
          0
        )
      )
    : null;

  // Supported financial chart series using shared cash-basis collection rule
  let financialOverview: {
    collectedThisMonth: number;
    collectedToday: number;
    expensesReady: boolean;
    dailySeries: FinancialDailyPoint[];
    weekPoints: FinancialChartPoint[];
    monthBuckets: FinancialChartPoint[];
  } | null = null;

  if (collectionsReady && moneyCollectedThisMonth !== null && todayCollection !== null) {
    const paymentsByDate = new Map<string, typeof allPayments>();
    allPayments.forEach((p) => {
      if (!p.paymentDate) return;
      const list = paymentsByDate.get(p.paymentDate) || [];
      list.push(p);
      paymentsByDate.set(p.paymentDate, list);
    });

    const expensesByDate = new Map<string, number>();
    if (expensesReady) {
      countableExpenses.forEach((e) => {
        if (!e.expenseDate) return;
        expensesByDate.set(
          e.expenseDate,
          roundMoney((expensesByDate.get(e.expenseDate) || 0) + Number(e.amount || 0))
        );
      });
    }

    const earliestWindowDate = addDaysIST(todayStr, -400);
    const activeDates = new Set<string>();
    paymentsByDate.forEach((_, dateKey) => {
      if (dateKey >= earliestWindowDate && dateKey <= todayStr) activeDates.add(dateKey);
    });
    if (expensesReady) {
      expensesByDate.forEach((_, dateKey) => {
        if (dateKey >= earliestWindowDate && dateKey <= todayStr) activeDates.add(dateKey);
      });
    }
    const dailySeries: FinancialDailyPoint[] = Array.from(activeDates)
      .sort()
      .map((date) => ({
        date,
        collected: sumNetConfirmedCollections(paymentsByDate.get(date) || []),
        expenses: expensesReady ? expensesByDate.get(date) || 0 : 0,
      }));

    const weekPoints: FinancialChartPoint[] = [];
    for (let i = 6; i >= 0; i--) {
      const dStr = addDaysIST(todayStr, -i);
      const dObj = new Date(dStr + "T12:00:00+05:30");
      weekPoints.push({
        key: dStr,
        label: dObj.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          timeZone: "Asia/Kolkata",
        }),
        collected: sumNetConfirmedCollections(paymentsByDate.get(dStr) || []),
      });
    }

    const bucketPayments: Array<typeof allPayments> = [[], [], [], []];
    allPayments.forEach((p) => {
      if (!p.paymentDate.startsWith(currentMonthPrefix)) return;
      const dayOfMonth = Number(p.paymentDate.slice(8, 10));
      if (dayOfMonth >= 1 && dayOfMonth <= 7) bucketPayments[0].push(p);
      else if (dayOfMonth <= 14) bucketPayments[1].push(p);
      else if (dayOfMonth <= 21) bucketPayments[2].push(p);
      else bucketPayments[3].push(p);
    });
    const monthLabels = ["1–7", "8–14", "15–21", "22+"];
    const monthBuckets: FinancialChartPoint[] = monthLabels.map((label, idx) => ({
      key: `w${idx + 1}`,
      label,
      collected: sumNetConfirmedCollections(bucketPayments[idx]),
    }));

    financialOverview = {
      collectedThisMonth: moneyCollectedThisMonth,
      collectedToday: todayCollection,
      expensesReady,
      dailySeries,
      weekPoints,
      monthBuckets,
    };
  }

  // Attendance 7D / 30D series + 7-day unique visitors count + per-branch today visits
  const attendanceByDate = new Map<string, number>();
  const todayVisitsByBranch = new Map<string, number>();
  const sevenDayStartStr = addDaysIST(todayStr, -6);
  const uniqueMembers7DSet = new Set<string>();

  deduplicateById(attendance60DaysRes.data || []).forEach((a) => {
    if (a.check_in_date) {
      attendanceByDate.set(a.check_in_date, (attendanceByDate.get(a.check_in_date) || 0) + 1);
      if (a.check_in_date === todayStr && a.branch_id) {
        todayVisitsByBranch.set(a.branch_id, (todayVisitsByBranch.get(a.branch_id) || 0) + 1);
      }
      if (a.member_id && a.check_in_date >= sevenDayStartStr && a.check_in_date <= todayStr) {
        uniqueMembers7DSet.add(a.member_id);
      }
    }
  });

  const points30D: AttendanceTrendPoint[] = [];
  for (let i = 29; i >= 0; i--) {
    const dStr = addDaysIST(todayStr, -i);
    const count = attendanceByDate.get(dStr) || 0;
    const dObj = new Date(dStr + "T12:00:00+05:30");
    const dayLabel = dObj.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      timeZone: "Asia/Kolkata",
    });
    points30D.push({ date: dStr, dayLabel, count });
  }
  const points7D = points30D.slice(-7);

  // Mutually exclusive active-contract status overview (aligned with Reports operational snapshot)
  const healthyActiveCount = operationalSnapshot.healthyActiveMembers;
  const expiringSoonMemberCount = operationalSnapshot.expiringSoonMembers;

  const membersOverviewSegments: MembersOverviewSegment[] = [
    {
      key: "active",
      label: "Active",
      count: healthyActiveCount,
      tone: "success",
      href: `/app/${gymId}/members`,
    },
    {
      key: "expiring",
      label: "Expiring soon",
      count: expiringSoonMemberCount,
      tone: "warning",
      href: `/app/${gymId}/follow-ups`,
    },
  ];
  const membersOverviewTotal = healthyActiveCount + expiringSoonMemberCount;

  const needsAttention: NeedsAttentionSummary = {
    expiringCount,
    expiringRenewalValue: roundedExpiringValue,
    unpaidBalancesCount: roundedPendingDues !== null ? unpaidBalancesCount : null,
    pendingDuesTotal: roundedPendingDues,
    pendingPaymentApprovalsCount,
    unassignedCount,
  };

  // Recent Activity Feed (Check-ins, Payments, Memberships, New Members, New Plans)
  const rawActivityItems: RecentActivityItem[] = [];

  (recentAttendanceRes.data || []).forEach((ci) => {
    const member = ci.members as unknown as {
      id?: string;
      full_name?: string;
      branches?: { name: string } | null;
    } | null;
    if (!ci.check_in_time) return;
    const methodLabel =
      typeof ci.check_in_method === "string" && ci.check_in_method.trim()
        ? ci.check_in_method.trim().toUpperCase()
        : "Check-in";
    const metaParts = [methodLabel, member?.branches?.name].filter(Boolean);
    rawActivityItems.push({
      id: `att-${ci.id}`,
      type: "check_in",
      title: `${member?.full_name || "Member"} checked in`,
      meta: metaParts.join(" · "),
      timestamp: ci.check_in_time,
      href: `/app/${gymId}/attendance`,
    });
  });

  if (collectionsReady && !recentPaymentsRes.error) {
    (recentPaymentsRes.data || []).forEach((p) => {
      const member = p.members as unknown as { id?: string; full_name?: string } | null;
      const paymentMethodRaw = (p as { payment_method?: string | null }).payment_method;
      if (!p.created_at) return;
      const amt = Number(p.amount || 0).toLocaleString("en-IN");
      const methodLabel = paymentMethodRaw
        ? paymentMethodRaw.replace(/_/g, " ").toUpperCase()
        : "Payment";
      const metaParts = [member?.full_name, methodLabel].filter(Boolean);
      rawActivityItems.push({
        id: `pay-${p.id}`,
        type: "payment",
        title: `Collected ₹${amt}`,
        meta: metaParts.join(" · "),
        timestamp: p.created_at,
        href: `/app/${gymId}/payments`,
      });
    });
  }

  (recentMembershipsRes.data || []).forEach((ms) => {
    const member = ms.members as unknown as { id?: string; full_name?: string } | null;
    const plan = ms.membership_plans as unknown as { name?: string } | null;
    if (!ms.created_at) return;
    const verb = ms.status === "renewed" ? "Membership renewed" : "Membership assigned";
    const metaParts = [member?.full_name, plan?.name].filter(Boolean);
    rawActivityItems.push({
      id: `ms-${ms.id}`,
      type: "membership",
      title: verb,
      meta: metaParts.join(" · "),
      timestamp: ms.created_at,
      href: `/app/${gymId}/memberships`,
    });
  });

  [...allMembers]
    .filter((m) => !!m.created_at)
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
    .slice(0, 5)
    .forEach((m) => {
      const isMigrated = Boolean((m as { imported_at?: string | null }).imported_at);
      rawActivityItems.push({
        id: `mem-${m.id}`,
        type: "member",
        title: m.full_name || "Member",
        meta: isMigrated ? "Migrated member" : "New member added",
        timestamp: m.created_at,
        href: `/app/${gymId}/members/${m.id}`,
      });
    });

  [...plansList]
    .filter((p) => !!p.created_at)
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
    .slice(0, 3)
    .forEach((p) => {
      rawActivityItems.push({
        id: `plan-${p.id}`,
        type: "plan",
        title: p.name,
        meta: "Membership plan created",
        timestamp: p.created_at,
        href: `/app/${gymId}/memberships?tab=plans`,
      });
    });

  const recentActivities = rawActivityItems
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 5);

  // Multi-branch comparison rows (only in All Branches view when 2+ branches exist)
  const branchPerformance: BranchPerformanceItem[] | null =
    !isValidBranchFilter && branchList.length > 1
      ? branchList.map((b) => ({
          id: b.id,
          name: b.name,
          todayCollection: collectionsReady
            ? sumNetConfirmedCollections(todayPayments.filter((p) => p.branchId === b.id))
            : null,
          pendingDues:
            duesReady && (!hasUnknownBalances || (duesByBranch.get(b.id) || 0) > 0)
              ? roundMoney(duesByBranch.get(b.id) || 0)
              : null,
          todayVisits: todayVisitsByBranch.get(b.id) || 0,
        }))
      : null;

  const currentBranchName =
    branchList.find((b) => b.id === selectedBranchId)?.name ||
    (branchList.length === 1 ? branchList[0]?.name : "All Branches");

  return (
    <div className="space-y-4 max-w-[1260px] mx-auto text-foreground">
      <DashboardViewClient
        gymId={gymId}
        gymName={gym?.name || "GymApra"}
        branchName={currentBranchName}
        selectedBranchId={selectedBranchId || gymBranchIds[0] || ""}
        explicitBranchId={selectedBranchId || ""}
        branches={branchList.map((b) => ({ id: b.id, name: b.name }))}
        quickImportBranches={quickImportBranches.map((b) => ({ id: b.id, name: b.name }))}
        userFirstName={userFirstName}
        greeting={greeting}
        todayIST={todayStr}
        formattedDateIST={formattedDateIST}
        generatedAtIso={generatedAtIso}
        capabilities={capabilities}
        kpis={{
          activeMembersCount,
          presentTodayCount: todayCheckIns,
          moneyCollectedThisMonth,
          todayCollection,
          todayUpiCollection,
          pendingDuesTotal: roundedPendingDues,
          unpaidBalancesCount: roundedPendingDues !== null ? unpaidBalancesCount : null,
        }}
        hasUnknownBalances={hasUnknownBalances}
        financialOverview={financialOverview}
        branchPerformance={branchPerformance}
        attendanceTrend={{
          points7D,
          points30D,
          uniqueMembers7D: uniqueMembers7DSet.size,
        }}
        membersOverview={{
          totalWithKnownStatus: membersOverviewTotal,
          segments: membersOverviewSegments,
          hasOtherMembers: totalMembersCount > membersOverviewTotal,
        }}
        needsAttention={needsAttention}
        recentActivities={recentActivities}
        modalPlans={modalPlans}
        pilotStatus={pilotStatus}
        loadError={loadError}
        setupProgress={{
          plansCount,
          membersCount: totalMembersCount,
        }}
      />
    </div>
  );
}
