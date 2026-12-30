import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getCachedGymAuthContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import {
  getLocalTodayDateString,
  isoTimestampToISTDate,
} from "@/lib/reports/report-utils";
import { fetchAllPaginatedRows, isCompleteRead } from "@/lib/supabase/paginate";
import { APP_TIMEZONE } from "@/lib/config/timezone";
import {
  summarizeOpeningBalancesFromMemberships,
  type MigratedBalancesSummary,
} from "@/lib/payments/migrated-balances";
import {
  UnifiedReportsClient,
  type UnifiedReportAttendance,
  type UnifiedReportExpense,
  type UnifiedReportMember,
  type UnifiedReportMembership,
  type UnifiedReportPayment,
  type UnifiedReportTab,
} from "@/components/reports/unified-reports-client";

interface ReportsPageProps {
  params: Promise<{ gymId: string }>;
  searchParams?: Promise<{ branchId?: string; tab?: string }>;
}

const VALID_TABS = new Set<UnifiedReportTab>([
  "overview",
  "financial",
  "members",
  "attendance",
]);

export default async function ReportsPage({
  params,
  searchParams,
}: ReportsPageProps) {
  const [{ gymId }, resolvedSearchParams, cookieStore] = await Promise.all([
    params,
    searchParams ? searchParams : Promise.resolve({} as { tab?: string; branchId?: string }),
    cookies(),
  ]);

  const [authContext, supabase] = await Promise.all([
    getCachedGymAuthContext(gymId),
    createClient(),
  ]);
  if (!hasCapability(authContext.role, "reports:view")) {
    redirect(`/app/${gymId}/attendance`);
  }

  // Strictly enforce separate financial:view capability before any payment/expense query
  const canViewFinancials = hasCapability(authContext.role, "financial:view");

  const requestedTab = resolvedSearchParams.tab;
  const initialTab: UnifiedReportTab =
    requestedTab &&
    VALID_TABS.has(requestedTab as UnifiedReportTab) &&
    (canViewFinancials || requestedTab !== "financial")
      ? (requestedTab as UnifiedReportTab)
      : "overview";

  const cookieBranch = cookieStore.get(`gymapra_branch_${gymId}`)?.value;
  const requestedBranchId =
    resolvedSearchParams.branchId !== undefined
      ? resolvedSearchParams.branchId
      : cookieBranch;

  const branchContext = resolveBranchContext({
    role: authContext.role,
    authorizedBranchIds: authContext.branchIds,
    requestedBranchId,
  });

  const selectedBranchId = branchContext.selectedBranchId;
  const effectiveBranchIds = branchContext.effectiveBranchIds;
  const activeBranchFilterIds = selectedBranchId ? [selectedBranchId] : effectiveBranchIds;
  const hasBranchScope = activeBranchFilterIds.length > 0;

  interface DbMember {
    id: string;
    full_name: string;
    status: string;
    branch_id: string;
    created_at: string;
    joining_date?: string | null;
    imported_at?: string | null;
  }

  interface DbMembership {
    id: string;
    member_id: string;
    plan_id?: string | null;
    start_date: string;
    end_date: string;
    status: string;
    branch_id?: string | null;
    is_imported?: boolean | null;
    agreed_fee?: number | string | null;
    opening_paid_amount?: number | string | null;
    opening_due_amount?: number | string | null;
    membership_plans?: { name?: string; price?: number | string | null } | null;
    members?: { branch_id?: string } | null;
  }

  interface DbAttendance {
    id: string;
    member_id: string;
    branch_id: string;
    check_in_date: string;
    check_in_method?: string | null;
  }

  interface DbPayment {
    id: string;
    amount: number | string;
    payment_method: string;
    payment_status: string;
    payment_date: string;
    membership_id?: string | null;
    branch_id: string;
  }

  interface DbExpense {
    id: string;
    amount: number | string;
    category: string;
    expense_date: string;
    payment_method: string;
    branch_id: string;
    status?: string | null;
  }

  const emptyPaginated = <T,>() =>
    Promise.resolve({
      data: [] as T[],
      error: null as { message: string } | null,
      truncated: false,
      pagesFetched: 0,
    });

  // 1. Members Query (paginated + strict branch scope)
  const membersPromise = hasBranchScope
    ? fetchAllPaginatedRows<DbMember>(() =>
        supabase
          .from("members")
          .select("id, full_name, status, branch_id, created_at, joining_date, imported_at")
          .eq("gym_id", gymId)
          .in("branch_id", activeBranchFilterIds)
          .order("created_at", { ascending: false })
          .order("id", { ascending: true })
      )
    : emptyPaginated<DbMember>();

  // 2. Memberships Query (paginated + SQL branch scope so >1,000 rows cannot truncate a branch)
  const membershipsPromise = hasBranchScope
    ? fetchAllPaginatedRows<DbMembership>(() =>
        supabase
          .from("memberships")
          .select(
            "id, member_id, plan_id, start_date, end_date, status, branch_id, is_imported, agreed_fee, opening_paid_amount, opening_due_amount, membership_plans(name, price), members(branch_id)"
          )
          .eq("gym_id", gymId)
          .in("branch_id", activeBranchFilterIds)
          .order("end_date", { ascending: false })
          .order("id", { ascending: true })
      )
    : emptyPaginated<DbMembership>();

  // 3. Attendance Query (paginated up to 50,000 rows, eliminating silent 5,000-row cap)
  const attendancePromise = hasBranchScope
    ? fetchAllPaginatedRows<DbAttendance>(() =>
        supabase
          .from("attendance")
          .select("id, member_id, branch_id, check_in_date, check_in_method")
          .eq("gym_id", gymId)
          .in("branch_id", activeBranchFilterIds)
          .order("check_in_date", { ascending: false })
          .order("id", { ascending: true })
      )
    : emptyPaginated<DbAttendance>();

  // 4 & 5. Financial Queries ONLY when authorized via financial:view (single execution)
  const financialPromise =
    canViewFinancials && hasBranchScope
      ? Promise.all([
          fetchAllPaginatedRows<DbPayment>(() =>
            supabase
              .from("payments")
              .select(
                "id, amount, payment_method, payment_status, payment_date, membership_id, branch_id"
              )
              .eq("gym_id", gymId)
              .in("branch_id", activeBranchFilterIds)
              .order("payment_date", { ascending: false })
              .order("id", { ascending: true })
          ),
          fetchAllPaginatedRows<DbExpense>(() =>
            supabase
              .from("expenses")
              .select("id, amount, category, expense_date, payment_method, branch_id, status")
              .eq("gym_id", gymId)
              .in("branch_id", activeBranchFilterIds)
              .order("expense_date", { ascending: false })
              .order("id", { ascending: true })
          ),
        ])
      : Promise.all([emptyPaginated<DbPayment>(), emptyPaginated<DbExpense>()]);

  const [[membersRes, membershipsRes, attendanceRes], [paymentsRes, expensesRes]] =
    await Promise.all([
      Promise.all([membersPromise, membershipsPromise, attendancePromise]),
      financialPromise,
    ]);

  const queryErrors = [
    membersRes.error,
    membershipsRes.error,
    attendanceRes.error,
    paymentsRes.error,
    expensesRes.error,
  ].filter(Boolean);

  const nonAttendanceTruncated = Boolean(
    membersRes.truncated ||
      membershipsRes.truncated ||
      paymentsRes.truncated ||
      expensesRes.truncated
  );

  const financialReady = canViewFinancials && hasBranchScope &&
    isCompleteRead(paymentsRes) && isCompleteRead(expensesRes) && isCompleteRead(membershipsRes);
  const loadError = canViewFinancials && hasBranchScope && !financialReady
    ? "Financial report data is unavailable or incomplete. Please retry."
    : queryErrors.length > 0
      ? "Some report data could not be refreshed right now. Try retrying."
      : nonAttendanceTruncated
        ? "Dataset pagination limit (50,000 rows) reached for one or more report tables."
        : null;

  const members: UnifiedReportMember[] = (membersRes.data || []).map((m) => {
    const createdDateIST = isoTimestampToISTDate(m.created_at);
    const isMigrated = Boolean(m.imported_at);
    return {
      id: m.id,
      fullName: m.full_name || "Unknown Member",
      status: m.status || "inactive",
      branchId: m.branch_id,
      createdDateIST,
      joiningDateIST: m.joining_date || (isMigrated ? "" : createdDateIST),
      isMigrated,
    };
  });

  const filteredMemberships = (membershipsRes.data || []).filter((m) => {
    const memberBranchId = m.branch_id || m.members?.branch_id;
    if (!memberBranchId || !hasBranchScope) return false;
    return selectedBranchId
      ? memberBranchId === selectedBranchId
      : effectiveBranchIds.includes(memberBranchId);
  });

  const memberships: UnifiedReportMembership[] = filteredMemberships.map((m) => ({
    id: m.id,
    memberId: m.member_id,
    planId: m.plan_id,
    planName: m.membership_plans?.name || "Standard Plan",
    planPrice:
      m.membership_plans?.price !== null && m.membership_plans?.price !== undefined
        ? Number(m.membership_plans.price)
        : null,
    startDate: m.start_date,
    endDate: m.end_date,
    status: m.status,
    branchId: m.branch_id || m.members?.branch_id || "",
  }));

  const rawAttendance = attendanceRes.data || [];
  const attendanceTruncated = Boolean(attendanceRes.truncated);
  const attendance: UnifiedReportAttendance[] = rawAttendance.map((a) => ({
    id: a.id,
    memberId: a.member_id,
    branchId: a.branch_id,
    checkInDate: a.check_in_date,
    checkInMethod: a.check_in_method,
  }));

  const payments: UnifiedReportPayment[] | null = financialReady
    ? paymentsRes.data.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        paymentMethod: p.payment_method,
        paymentStatus: p.payment_status,
        paymentDate: String(p.payment_date).slice(0, 10),
        membershipId: p.membership_id,
        branchId: p.branch_id,
      }))
    : null;

  const expenses: UnifiedReportExpense[] | null = financialReady
    ? expensesRes.data.map((e) => ({
        id: e.id,
        amount: Number(e.amount),
        category: e.category,
        expenseDate: String(e.expense_date).slice(0, 10),
        paymentMethod: e.payment_method,
        branchId: e.branch_id,
        status: e.status ?? "recorded",
      }))
    : null;

  const memberImportedAtById = new Map<string, string | null>();
  for (const m of membersRes.data || []) {
    memberImportedAtById.set(m.id, m.imported_at ?? null);
  }

  const openingBalancesSummary: MigratedBalancesSummary | null = financialReady
    ? summarizeOpeningBalancesFromMemberships({
        memberships: filteredMemberships.map((ms) => ({
          id: ms.id,
          member_id: ms.member_id,
          status: ms.status,
          is_imported: ms.is_imported,
          agreed_fee: ms.agreed_fee,
          opening_paid_amount: ms.opening_paid_amount,
          opening_due_amount: ms.opening_due_amount,
          planPrice: ms.membership_plans?.price ?? null,
        })),
        payments: paymentsRes.data,
        memberImportedAtById,
      })
    : null;

  const authorizedBranches =
    branchContext.effectiveBranchIds.length > 0
      ? authContext.accessibleBranches.filter((b) =>
          branchContext.effectiveBranchIds.includes(b.id)
        )
      : authContext.accessibleBranches;

  const activeBranch = authContext.branches.find(
    (b) => b.id === branchContext.selectedBranchId
  );
  const activeBranchName = activeBranch ? activeBranch.name : "All Branches";
  const isMultiBranchScope =
    !branchContext.selectedBranchId && authorizedBranches.length > 1;
  const todayStr = getLocalTodayDateString(APP_TIMEZONE);

  return (
    <div className="max-w-7xl mx-auto">
      <UnifiedReportsClient
        gymId={gymId}
        gymName={authContext.gym?.name || "GymApra"}
        activeBranchName={activeBranchName}
        branches={authorizedBranches}
        isMultiBranchScope={isMultiBranchScope}
        todayStr={todayStr}
        initialTab={initialTab}
        canViewFinancials={canViewFinancials}
        members={members}
        memberships={memberships}
        attendance={attendance}
        attendanceTruncated={attendanceTruncated}
        payments={payments}
        expenses={expenses}
        openingBalancesSummary={openingBalancesSummary}
        loadError={loadError}
      />
    </div>
  );
}
