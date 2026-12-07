import { createClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import {
  DashboardViewClient,
  type AttendanceTrendPoint,
  type FinancialChartPoint,
  type MembersOverviewSegment,
  type NeedsAttentionSummary,
  type RecentActivityItem,
} from "@/components/dashboard/dashboard-view-client";
import { getTodayIST } from "@/lib/utils";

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
  end_date: string;
  status: string;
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
    canRecordPayments: hasCapability(authContext.role, "payments:record"),
    canRecordAttendance: hasCapability(authContext.role, "attendance:record"),
    canManagePlans: hasCapability(authContext.role, "plans:manage"),
    canViewMembers: hasCapability(authContext.role, "members:view"),
    canViewReports: hasCapability(authContext.role, "reports:view"),
    canViewFinancials: hasCapability(authContext.role, "financial:view"),
  };
  const showFinancials = capabilities.canRecordPayments || capabilities.canViewFinancials;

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

  // Queries scoped by gym and active branch selection
  let allMembersQuery = supabase
    .from("members")
    .select("id, full_name, branch_id, status, created_at, memberships(id)")
    .eq("gym_id", gymId);
  if (isValidBranchFilter) {
    allMembersQuery = allMembersQuery.eq("branch_id", selectedBranchId);
  } else if (gymBranchIds.length > 0) {
    allMembersQuery = allMembersQuery.in("branch_id", gymBranchIds);
  }

  let plansQuery = supabase
    .from("membership_plans")
    .select("id, name, price, duration_days, branch_id, created_at, branches!inner(gym_id)")
    .eq("branches.gym_id", gymId)
    .eq("is_active", true);
  if (isValidBranchFilter) {
    plansQuery = plansQuery.eq("branch_id", selectedBranchId);
  } else if (gymBranchIds.length > 0) {
    plansQuery = plansQuery.in("branch_id", gymBranchIds);
  }

  let attendanceCountQuery = supabase
    .from("attendance")
    .select("id", { count: "exact", head: true })
    .eq("check_in_date", todayStr);
  if (isValidBranchFilter) {
    attendanceCountQuery = attendanceCountQuery.eq("branch_id", selectedBranchId);
  } else if (gymBranchIds.length > 0) {
    attendanceCountQuery = attendanceCountQuery.in("branch_id", gymBranchIds);
  }

  let attendance60DaysQuery = supabase
    .from("attendance")
    .select("id, member_id, check_in_date")
    .gte("check_in_date", sixtyDaysAgoStr);
  if (isValidBranchFilter) {
    attendance60DaysQuery = attendance60DaysQuery.eq("branch_id", selectedBranchId);
  } else if (gymBranchIds.length > 0) {
    attendance60DaysQuery = attendance60DaysQuery.in("branch_id", gymBranchIds);
  }

  let membershipsQuery = supabase
    .from("memberships")
    .select(
      "id, member_id, end_date, status, membership_plans(name, price, duration_days), members(id, full_name, phone, branch_id, branches(name))"
    )
    .eq("gym_id", gymId)
    .eq("status", "active");
  if (isValidBranchFilter) {
    membershipsQuery = membershipsQuery.eq("branch_id", selectedBranchId);
  } else if (gymBranchIds.length > 0) {
    membershipsQuery = membershipsQuery.in("branch_id", gymBranchIds);
  }

  let recentAttendanceQuery = supabase
    .from("attendance")
    .select(
      "id, check_in_time, check_in_method, member_id, members(id, full_name, branch_id, branches(name))"
    )
    .order("check_in_time", { ascending: false })
    .limit(5);
  if (isValidBranchFilter) {
    recentAttendanceQuery = recentAttendanceQuery.eq("branch_id", selectedBranchId);
  } else if (gymBranchIds.length > 0) {
    recentAttendanceQuery = recentAttendanceQuery.in("branch_id", gymBranchIds);
  }

  let recentMembershipsQuery = supabase
    .from("memberships")
    .select("id, created_at, status, members(id, full_name), membership_plans(name)")
    .eq("gym_id", gymId)
    .order("created_at", { ascending: false })
    .limit(5);
  if (isValidBranchFilter) {
    recentMembershipsQuery = recentMembershipsQuery.eq("branch_id", selectedBranchId);
  } else if (gymBranchIds.length > 0) {
    recentMembershipsQuery = recentMembershipsQuery.in("branch_id", gymBranchIds);
  }

  // Only query payments when role is authorized to view financial/payment data
  const buildPaymentsQueries = () => {
    let paymentsQuery = supabase
      .from("payments")
      .select("id, membership_id, amount, payment_method, payment_status, payment_date, created_at")
      .eq("gym_id", gymId);
    if (isValidBranchFilter) {
      paymentsQuery = paymentsQuery.eq("branch_id", selectedBranchId);
    } else if (gymBranchIds.length > 0) {
      paymentsQuery = paymentsQuery.in("branch_id", gymBranchIds);
    }

    let recentPaymentsQuery = supabase
      .from("payments")
      .select("id, amount, payment_status, created_at, members(id, full_name), branches(name)")
      .eq("gym_id", gymId)
      .in("payment_status", ["paid", "partial"])
      .order("created_at", { ascending: false })
      .limit(5);
    if (isValidBranchFilter) {
      recentPaymentsQuery = recentPaymentsQuery.eq("branch_id", selectedBranchId);
    } else if (gymBranchIds.length > 0) {
      recentPaymentsQuery = recentPaymentsQuery.in("branch_id", gymBranchIds);
    }

    return Promise.all([paymentsQuery, recentPaymentsQuery]);
  };

  const [
    allMembersRes,
    attendanceCountRes,
    attendance60DaysRes,
    membershipsRes,
    recentAttendanceRes,
    plansRes,
    recentMembershipsRes,
    [paymentsRes, recentPaymentsRes],
  ] = await Promise.all([
    allMembersQuery,
    attendanceCountQuery,
    attendance60DaysQuery,
    membershipsQuery,
    recentAttendanceQuery,
    plansQuery,
    recentMembershipsQuery,
    showFinancials
      ? buildPaymentsQueries()
      : Promise.resolve([
          { data: [], error: null },
          { data: [], error: null },
        ]),
  ]);

  const queryErrors = [
    allMembersRes.error,
    attendanceCountRes.error,
    attendance60DaysRes.error,
    paymentsRes.error,
    membershipsRes.error,
    plansRes.error,
  ].filter(Boolean);

  const loadError =
    queryErrors.length > 0
      ? "Some dashboard metrics could not be loaded. Try refreshing."
      : null;

  const gym = authContext.gym;
  const pilotStatus = authContext.trialStatus;
  const branchList = authContext.branches;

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

  const allMembers = allMembersRes.data || [];
  const activeMembers = allMembers.filter((m) => m.status === "active");
  const activeMembersCount = activeMembers.length;
  const totalMembersCount = allMembers.length;
  const unassignedCount = allMembers.filter(
    (m) => !m.memberships || m.memberships.length === 0
  ).length;

  const plansList = plansRes.data || [];
  const plansCount = plansList.length;
  const modalPlans = plansList.map((p) => ({
    id: p.id,
    name: p.name,
    price: Number(p.price || 0),
    durationDays: Number(p.duration_days || 30),
  }));

  const todayCheckIns = attendanceCountRes.count ?? 0;
  const rawMemberships = (membershipsRes.data || []) as unknown as RawMembershipItem[];

  // Authorized payments aggregation
  const allPayments = showFinancials ? paymentsRes.data || [] : [];
  const validPayments = allPayments.filter(
    (p) => p.payment_status === "paid" || p.payment_status === "partial"
  );
  const pendingPaymentApprovalsCount = showFinancials
    ? allPayments.filter((p) => p.payment_status === "pending").length
    : null;

  const todayCollection = showFinancials
    ? Math.round(
        validPayments
          .filter((p) => p.payment_date === todayStr)
          .reduce((sum, p) => sum + Number(p.amount), 0) * 100
      ) / 100
    : null;

  const moneyCollectedThisMonth = showFinancials
    ? Math.round(
        validPayments
          .filter((p) => p.payment_date?.startsWith(currentMonthPrefix))
          .reduce((sum, p) => sum + Number(p.amount), 0) * 100
      ) / 100
    : null;

  const paymentSumByMembership = new Map<string, number>();
  if (showFinancials) {
    validPayments.forEach((p) => {
      if (p.membership_id) {
        paymentSumByMembership.set(
          p.membership_id,
          (paymentSumByMembership.get(p.membership_id) || 0) + Number(p.amount)
        );
      }
    });
  }

  // Active memberships, Pending Dues (if authorized), and Expiring Soon (7d)
  let totalOutstandingDues = 0;
  let unpaidBalancesCount = 0;
  let expiringCount = 0;
  let expiringRenewalValue = 0;

  const activeMembershipByMember = new Map<string, RawMembershipItem>();
  const todayDateObj = new Date(todayStr + "T00:00:00+05:30");

  rawMemberships.forEach((m) => {
    const member = m.members;
    if (!member) return;
    if (!gymBranchIds.includes(member.branch_id)) return;
    if (isValidBranchFilter && member.branch_id !== selectedBranchId) return;

    const existing = activeMembershipByMember.get(m.member_id);
    if (!existing || m.end_date > existing.end_date) {
      activeMembershipByMember.set(m.member_id, m);
    }

    const planPrice = Number(m.membership_plans?.price || 0);
    if (showFinancials) {
      const paid = paymentSumByMembership.get(m.id) || 0;
      const dues = Math.max(0, planPrice - paid);
      if (dues > 0) {
        totalOutstandingDues += dues;
        unpaidBalancesCount += 1;
      }
    }

    const expDateObj = new Date(m.end_date + "T00:00:00+05:30");
    const daysLeft = Math.round(
      (expDateObj.getTime() - todayDateObj.getTime()) / (1000 * 60 * 60 * 24)
    );
    if (daysLeft >= 0 && daysLeft <= 7) {
      expiringCount += 1;
      if (showFinancials) {
        expiringRenewalValue += planPrice;
      }
    }
  });

  const roundedPendingDues = showFinancials
    ? Math.round(totalOutstandingDues * 100) / 100
    : null;
  const roundedExpiringValue = showFinancials
    ? Math.round(expiringRenewalValue * 100) / 100
    : null;

  // Supported financial chart series (Collected revenue only; expenses omitted pending dashboard query)
  let financialOverview: {
    collectedThisMonth: number;
    collectedToday: number;
    weekPoints: FinancialChartPoint[];
    monthBuckets: FinancialChartPoint[];
  } | null = null;

  if (showFinancials && moneyCollectedThisMonth !== null && todayCollection !== null) {
    const collectedByDate = new Map<string, number>();
    validPayments.forEach((p) => {
      if (p.payment_date) {
        collectedByDate.set(
          p.payment_date,
          (collectedByDate.get(p.payment_date) || 0) + Number(p.amount || 0)
        );
      }
    });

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
        collected: Math.round((collectedByDate.get(dStr) || 0) * 100) / 100,
      });
    }

    const bucketSums = [0, 0, 0, 0];
    validPayments.forEach((p) => {
      if (!p.payment_date?.startsWith(currentMonthPrefix)) return;
      const dayOfMonth = Number(p.payment_date.slice(8, 10));
      if (dayOfMonth >= 1 && dayOfMonth <= 7) bucketSums[0] += Number(p.amount || 0);
      else if (dayOfMonth <= 14) bucketSums[1] += Number(p.amount || 0);
      else if (dayOfMonth <= 21) bucketSums[2] += Number(p.amount || 0);
      else bucketSums[3] += Number(p.amount || 0);
    });
    const monthLabels = ["1–7", "8–14", "15–21", "22+"];
    const monthBuckets: FinancialChartPoint[] = monthLabels.map((label, idx) => ({
      key: `w${idx + 1}`,
      label,
      collected: Math.round(bucketSums[idx] * 100) / 100,
    }));

    financialOverview = {
      collectedThisMonth: moneyCollectedThisMonth,
      collectedToday: todayCollection,
      weekPoints,
      monthBuckets,
    };
  }

  // Attendance 7D / 30D series + 7-day unique visitors count
  const attendanceByDate = new Map<string, number>();
  const sevenDayStartStr = addDaysIST(todayStr, -6);
  const uniqueMembers7DSet = new Set<string>();

  (attendance60DaysRes.data || []).forEach((a) => {
    if (a.check_in_date) {
      attendanceByDate.set(a.check_in_date, (attendanceByDate.get(a.check_in_date) || 0) + 1);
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

  // Mutually exclusive active-contract status overview (Active non-expiring vs Expiring soon)
  // Expired status rows are excluded by the current `.eq("status", "active")` query and deferred cleanly.
  let healthyActiveCount = 0;
  let expiringSoonMemberCount = 0;
  activeMembers.forEach((m) => {
    const activeMembership = activeMembershipByMember.get(m.id);
    if (!activeMembership) return;
    const expDateObj = new Date(activeMembership.end_date + "T00:00:00+05:30");
    const daysLeft = Math.round(
      (expDateObj.getTime() - todayDateObj.getTime()) / (1000 * 60 * 60 * 24)
    );
    if (daysLeft >= 0 && daysLeft <= 7) {
      expiringSoonMemberCount += 1;
    } else if (daysLeft > 7) {
      healthyActiveCount += 1;
    }
  });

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
    unpaidBalancesCount: showFinancials ? unpaidBalancesCount : null,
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
    const branchLabel = member?.branches?.name ? ` (${member.branches.name})` : "";
    rawActivityItems.push({
      id: `att-${ci.id}`,
      type: "check_in",
      title: `${member?.full_name || "Member"} checked in${branchLabel}`,
      timestamp: ci.check_in_time,
      href: `/app/${gymId}/attendance`,
    });
  });

  if (capabilities.canRecordPayments || capabilities.canViewFinancials) {
    (recentPaymentsRes.data || []).forEach((p) => {
      const member = p.members as unknown as { id?: string; full_name?: string } | null;
      if (!p.created_at) return;
      const amt = Number(p.amount || 0).toLocaleString("en-IN");
      const memberSuffix = member?.full_name ? ` (${member.full_name})` : "";
      rawActivityItems.push({
        id: `pay-${p.id}`,
        type: "payment",
        title: `Payment of ₹${amt} received${memberSuffix}`,
        timestamp: p.created_at,
        href: `/app/${gymId}/payments`,
      });
    });
  }

  (recentMembershipsRes.data || []).forEach((ms) => {
    const member = ms.members as unknown as { id?: string; full_name?: string } | null;
    const plan = ms.membership_plans as unknown as { name?: string } | null;
    if (!ms.created_at) return;
    const verb = ms.status === "renewed" ? "membership renewed" : "membership assigned";
    const planLabel = plan?.name ? ` (${plan.name})` : "";
    rawActivityItems.push({
      id: `ms-${ms.id}`,
      type: "membership",
      title: `${member?.full_name || "Member"} ${verb}${planLabel}`,
      timestamp: ms.created_at,
      href: `/app/${gymId}/memberships`,
    });
  });

  [...allMembers]
    .filter((m) => !!m.created_at)
    .sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""))
    .slice(0, 5)
    .forEach((m) => {
      rawActivityItems.push({
        id: `mem-${m.id}`,
        type: "member",
        title: `New member added – ${m.full_name || "Member"}`,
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
        title: `Membership plan created – ${p.name}`,
        timestamp: p.created_at,
        href: `/app/${gymId}/memberships?tab=plans`,
      });
    });

  const recentActivities = rawActivityItems
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 5);

  const currentBranchName =
    branchList.find((b) => b.id === selectedBranchId)?.name ||
    (branchList.length === 1 ? branchList[0]?.name : "All Branches");

  return (
    <div className="space-y-4 max-w-7xl mx-auto text-foreground">
      <DashboardViewClient
        gymId={gymId}
        gymName={gym?.name || "GymApra"}
        branchName={currentBranchName}
        selectedBranchId={selectedBranchId || gymBranchIds[0] || ""}
        branches={branchList.map((b) => ({ id: b.id, name: b.name }))}
        userFirstName={userFirstName}
        greeting={greeting}
        formattedDateIST={formattedDateIST}
        generatedAtIso={generatedAtIso}
        capabilities={capabilities}
        kpis={{
          activeMembersCount,
          presentTodayCount: todayCheckIns,
          moneyCollectedThisMonth,
          todayCollection,
          pendingDuesTotal: roundedPendingDues,
          unpaidBalancesCount: showFinancials ? unpaidBalancesCount : null,
        }}
        financialOverview={financialOverview}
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
