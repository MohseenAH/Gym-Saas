import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getCachedGymAuthContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { cookies } from "next/headers";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import { getTodayIST, getISTDateString } from "@/lib/utils";
import { ExpenseLedgerClient } from "@/components/expenses/expense-ledger-client";
import { type ExpenseItem } from "@/components/expenses/expense-modals";

interface AllExpensesPageProps {
  params: Promise<{ gymId: string }>;
  searchParams?: Promise<{
    branchId?: string;
    category?: string;
    period?: string;
    startDate?: string;
    endDate?: string;
  }>;
}

export default async function AllExpensesPage({ params, searchParams }: AllExpensesPageProps) {
  const { gymId } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};

  // Financial route lockdown: Floor staff and trainers cannot access expense ledgers
  const authContext = await getCachedGymAuthContext(gymId);
  if (!hasCapability(authContext.role, "expenses:manage")) {
    redirect(`/app/${gymId}/attendance`);
  }

  const cookieStore = await cookies();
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

  // Fail closed when a non-owner has zero assigned branches
  const hasAnyBranchAccess =
    branchContext.canSelectAll || branchContext.effectiveBranchIds.length > 0;

  let expensesQuery = supabase
    .from("expenses")
    .select(
      "id, branch_id, category, amount, expense_date, payment_method, description, receipt_url, created_by, status, created_at, branches(name)"
    )
    .eq("gym_id", gymId)
    .order("expense_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (branchContext.selectedBranchId) {
    expensesQuery = expensesQuery.eq("branch_id", branchContext.selectedBranchId);
  } else if (branchContext.effectiveBranchIds.length > 0) {
    expensesQuery = expensesQuery.in("branch_id", branchContext.effectiveBranchIds);
  }

  const [expensesRes, { data: gymMeta }] = await Promise.all([
    hasAnyBranchAccess
      ? expensesQuery
      : Promise.resolve({ data: [], error: null }),
    supabase.from("gyms").select("created_at").eq("id", gymId).maybeSingle(),
  ]);

  const rawExpenses = expensesRes.data || [];

  const creatorIds = Array.from(
    new Set(
      rawExpenses
        .map((e) => (e as { created_by?: string | null }).created_by)
        .filter((id): id is string => Boolean(id))
    )
  );
  const creatorNameMap = new Map<string, string>();
  if (creatorIds.length > 0) {
    const { data: profilesData } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", creatorIds);
    (profilesData || []).forEach((p) => {
      if (p.id && p.full_name) creatorNameMap.set(p.id, p.full_name);
    });
  }

  const branches = authContext.accessibleBranches;

  const formattedExpenses: ExpenseItem[] = rawExpenses.map((e) => {
    const branchInfo = e.branches as unknown as { name?: string } | null;
    const creatorId = (e as { created_by?: string | null }).created_by || null;
    return {
      id: e.id,
      branch_id: e.branch_id,
      category: e.category as ExpenseItem["category"],
      amount: Number(e.amount),
      expense_date: e.expense_date,
      payment_method: e.payment_method as ExpenseItem["payment_method"],
      description: e.description,
      receipt_url: (e as { receipt_url?: string | null }).receipt_url ?? null,
      status: (e as { status?: string | null }).status ?? "recorded",
      created_by_name: creatorId ? creatorNameMap.get(creatorId) || null : null,
      created_at: e.created_at,
      branch_name: branchInfo?.name || "Main Branch",
      branches: branchInfo,
    };
  });

  const canManage = hasCapability(authContext.role, "expenses:manage");
  const canDelete = ["owner", "partner", "manager"].includes(authContext.role);
  const todayStr = getTodayIST();
  const gymCreatedDate = gymMeta?.created_at ? getISTDateString(gymMeta.created_at) : null;

  return (
    <div className="max-w-7xl mx-auto">
      <ExpenseLedgerClient
        gymId={gymId}
        branches={branches.map((b) => ({ id: b.id, name: b.name }))}
        selectedBranchId={branchContext.selectedBranchId}
        canSelectAllBranches={branchContext.canSelectAll}
        initialExpenses={formattedExpenses}
        canManage={canManage}
        canDelete={canDelete}
        todayStr={todayStr}
        gymCreatedDate={gymCreatedDate}
        initialCategory={resolvedSearchParams.category}
        initialPeriod={resolvedSearchParams.period}
        initialCustomStartDate={resolvedSearchParams.startDate}
        initialCustomEndDate={resolvedSearchParams.endDate}
        queryError={expensesRes.error?.message || null}
      />
    </div>
  );
}
