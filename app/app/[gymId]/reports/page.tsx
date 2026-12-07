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
import { APP_TIMEZONE } from "@/lib/config/timezone";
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
  const { gymId } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};

  const authContext = await getCachedGymAuthContext(gymId);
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

  const cookieStore = await cookies();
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

  const supabase = await createClient();

  // 1. Members Query (branch scoped)
  let membersQuery = supabase
    .from("members")
    .select("id, full_name, status, branch_id, created_at")
    .eq("gym_id", gymId)
    .order("created_at", { ascending: false });

  if (branchContext.selectedBranchId) {
    membersQuery = membersQuery.eq("branch_id", branchContext.selectedBranchId);
  } else if (branchContext.effectiveBranchIds.length > 0) {
    membersQuery = membersQuery.in("branch_id", branchContext.effectiveBranchIds);
  }

  // 2. Memberships Query
  const membershipsQuery = supabase
    .from("memberships")
    .select(
      "id, member_id, plan_id, start_date, end_date, status, branch_id, membership_plans(name), members(branch_id)"
    )
    .eq("gym_id", gymId)
    .order("end_date", { ascending: false });

  // 3. Attendance Query
  let attendanceQuery = supabase
    .from("attendance")
    .select("id, member_id, branch_id, check_in_date, check_in_method")
    .eq("gym_id", gymId)
    .order("check_in_date", { ascending: false })
    .limit(5000);

  if (branchContext.selectedBranchId) {
    attendanceQuery = attendanceQuery.eq("branch_id", branchContext.selectedBranchId);
  } else if (branchContext.effectiveBranchIds.length > 0) {
    attendanceQuery = attendanceQuery.in("branch_id", branchContext.effectiveBranchIds);
  }

  // 4 & 5. Financial Queries ONLY when authorized via financial:view
  const financialPromise = canViewFinancials
    ? (() => {
        let paymentsQuery = supabase
          .from("payments")
          .select(
            "id, amount, payment_method, payment_status, payment_date, membership_id, branch_id"
          )
          .eq("gym_id", gymId)
          .order("payment_date", { ascending: false });

        let expensesQuery = supabase
          .from("expenses")
          .select("id, amount, category, expense_date, payment_method, branch_id")
          .eq("gym_id", gymId)
          .order("expense_date", { ascending: false });

        if (branchContext.selectedBranchId) {
          paymentsQuery = paymentsQuery.eq("branch_id", branchContext.selectedBranchId);
          expensesQuery = expensesQuery.eq("branch_id", branchContext.selectedBranchId);
        } else if (branchContext.effectiveBranchIds.length > 0) {
          paymentsQuery = paymentsQuery.in("branch_id", branchContext.effectiveBranchIds);
          expensesQuery = expensesQuery.in("branch_id", branchContext.effectiveBranchIds);
        }

        return Promise.all([paymentsQuery, expensesQuery]);
      })()
    : Promise.resolve([
        { data: null, error: null },
        { data: null, error: null },
      ] as const);

  const [[membersRes, membershipsRes, attendanceRes], [paymentsRes, expensesRes]] =
    await Promise.all([
      Promise.all([membersQuery, membershipsQuery, attendanceQuery]),
      financialPromise,
    ]);

  const queryErrors = [
    membersRes.error,
    membershipsRes.error,
    attendanceRes.error,
    paymentsRes.error,
    expensesRes.error,
  ].filter(Boolean);

  const loadError =
    queryErrors.length > 0
      ? "Some report data could not be refreshed right now. Try retrying."
      : null;

  interface DbMember {
    id: string;
    full_name: string;
    status: string;
    branch_id: string;
    created_at: string;
  }

  interface DbMembership {
    id: string;
    member_id: string;
    plan_id?: string | null;
    start_date: string;
    end_date: string;
    status: string;
    branch_id?: string | null;
    membership_plans?: { name?: string } | null;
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
  }

  const members: UnifiedReportMember[] = (
    (membersRes.data as unknown as DbMember[]) || []
  ).map((m) => ({
    id: m.id,
    fullName: m.full_name || "Unknown Member",
    status: m.status || "inactive",
    branchId: m.branch_id,
    createdDateIST: isoTimestampToISTDate(m.created_at),
  }));

  const filteredMemberships = (
    (membershipsRes.data as unknown as DbMembership[]) || []
  ).filter((m) => {
    const memberBranchId = m.branch_id || m.members?.branch_id;
    if (!memberBranchId) return false;
    return branchContext.selectedBranchId
      ? memberBranchId === branchContext.selectedBranchId
      : branchContext.effectiveBranchIds.length === 0 ||
          branchContext.effectiveBranchIds.includes(memberBranchId);
  });

  const memberships: UnifiedReportMembership[] = filteredMemberships.map((m) => ({
    id: m.id,
    memberId: m.member_id,
    planId: m.plan_id,
    planName: m.membership_plans?.name || "Standard Plan",
    startDate: m.start_date,
    endDate: m.end_date,
    status: m.status,
    branchId: m.branch_id || m.members?.branch_id || "",
  }));

  const rawAttendance = (attendanceRes.data as unknown as DbAttendance[]) || [];
  const attendanceTruncated = rawAttendance.length >= 5000;
  const attendance: UnifiedReportAttendance[] = rawAttendance.map((a) => ({
    id: a.id,
    memberId: a.member_id,
    branchId: a.branch_id,
    checkInDate: a.check_in_date,
    checkInMethod: a.check_in_method,
  }));

  const payments: UnifiedReportPayment[] | null = canViewFinancials
    ? ((paymentsRes.data as unknown as DbPayment[]) || []).map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        paymentMethod: p.payment_method,
        paymentStatus: p.payment_status,
        paymentDate: String(p.payment_date).slice(0, 10),
        membershipId: p.membership_id,
        branchId: p.branch_id,
      }))
    : null;

  const expenses: UnifiedReportExpense[] | null = canViewFinancials
    ? ((expensesRes.data as unknown as DbExpense[]) || []).map((e) => ({
        id: e.id,
        amount: Number(e.amount),
        category: e.category,
        expenseDate: String(e.expense_date).slice(0, 10),
        paymentMethod: e.payment_method,
        branchId: e.branch_id,
      }))
    : null;

  const authorizedBranches =
    branchContext.effectiveBranchIds.length > 0
      ? authContext.branches.filter((b) =>
          branchContext.effectiveBranchIds.includes(b.id)
        )
      : authContext.branches;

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
        loadError={loadError}
      />
    </div>
  );
}
