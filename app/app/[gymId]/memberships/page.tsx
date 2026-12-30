import { createClient } from "@/lib/supabase/server";
import { fetchAllPaginatedRows, isCompleteRead } from "@/lib/supabase/paginate";
import { cookies } from "next/headers";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import {
  MembershipsClient,
  MembershipItem,
  AssignableUnassignedMember,
} from "@/components/memberships/memberships-client";
import { MembershipPlanOption } from "@/components/memberships/manage-membership-modal";
import { PlanDetailItem } from "@/components/memberships/plans-manager-client";
import { AssignableMember } from "@/components/memberships/assign-membership-modal";
import { getTodayIST, resolveInitialMembershipsTab } from "@/lib/utils";
import { OFFERS_ENABLED } from "@/lib/navigation/app-nav";
import {
  classifyMembershipLifecycle,
  computeMembershipFinancials,
} from "@/lib/utils/membership-dues";

interface MembershipsPageProps {
  params: Promise<{ gymId: string }>;
  searchParams?: Promise<{ branchId?: string; tab?: string; view?: string }>;
}

export default async function MembershipsPage({
  params,
  searchParams,
}: MembershipsPageProps) {
  const [{ gymId }, resolvedSearchParams, cookieStore, authContext] = await Promise.all([
    params,
    searchParams ? searchParams : Promise.resolve({} as { branchId?: string; tab?: string }),
    cookies(),
    params.then(({ gymId: id }) => getAuthorizedActionContext({ gymId: id, capability: "members:view" })),
  ]);

  const canManagePlans = hasCapability(authContext.role, "plans:manage");
  const canManageMembers = hasCapability(authContext.role, "members:manage");

  // Resolve branch context from searchParams or persistent cookie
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

  // 1. Fetch membership plans, payments, members, and memberships in parallel with index-backed branch scoping
  let plansQuery = supabase
    .from("membership_plans")
    .select(
      "id, name, description, price, duration_days, is_active, branch_id, created_at, branches!inner(id, name, gym_id)"
    )
    .eq("branches.gym_id", gymId)
    .order("created_at", { ascending: false });

  if (branchContext.selectedBranchId) {
    plansQuery = plansQuery.eq("branch_id", branchContext.selectedBranchId);
  } else if (branchContext.effectiveBranchIds.length > 0) {
    plansQuery = plansQuery.in("branch_id", branchContext.effectiveBranchIds);
  }

  const canReadPayments =
    authContext.role === "owner" ||
    authContext.role === "partner" ||
    authContext.role === "manager";

  const paymentsPromise = canReadPayments
    ? fetchAllPaginatedRows<{ id: string; membership_id: string | null; amount: number | string; payment_status: string; branch_id: string }>(() => {
        let q = supabase
          .from("payments")
          .select("id, membership_id, amount, payment_status, branch_id")
          .eq("gym_id", gymId)
          .order("id", { ascending: true });
        if (branchContext.selectedBranchId) {
          q = q.eq("branch_id", branchContext.selectedBranchId);
        } else if (branchContext.effectiveBranchIds.length > 0) {
          q = q.in("branch_id", branchContext.effectiveBranchIds);
        }
        return q;
      })
    : Promise.resolve({ data: [] as Array<{ id: string; membership_id: string | null; amount: number | string; payment_status: string; branch_id: string }>, error: null, truncated: false, pagesFetched: 0 });

  const membersPromise = fetchAllPaginatedRows<Record<string, unknown>>(() => {
    let q = supabase
      .from("members")
      .select(
        "id, full_name, phone, branch_id, status, created_at, imported_at, branches(id, name), memberships(id)"
      )
      .eq("status", "active")
      .order("full_name", { ascending: true })
      .order("id", { ascending: true });
    if (branchContext.selectedBranchId) {
      q = q.eq("branch_id", branchContext.selectedBranchId);
    } else if (branchContext.effectiveBranchIds.length > 0) {
      q = q.in("branch_id", branchContext.effectiveBranchIds);
    }
    return q;
  });

  const membershipsPromise = fetchAllPaginatedRows<Record<string, unknown>>(() => {
    let q = supabase
      .from("memberships")
      .select(
        "id, member_id, branch_id, plan_id, start_date, end_date, status, agreed_fee, is_imported, opening_paid_amount, opening_due_amount, notes, created_at, membership_plans(id, name, price, duration_days), members(id, full_name, phone, email, branch_id, imported_at, branches(name))"
      )
      .order("end_date", { ascending: false })
      .order("id", { ascending: true });
    if (branchContext.selectedBranchId) {
      q = q.eq("branch_id", branchContext.selectedBranchId);
    } else if (branchContext.effectiveBranchIds.length > 0) {
      q = q.in("branch_id", branchContext.effectiveBranchIds);
    }
    return q;
  });

  const [plansRes, paymentsRes, membersRes, membershipsRes, offersRes] =
    await Promise.all([
      plansQuery,
      paymentsPromise,
      membersPromise,
      membershipsPromise,
      OFFERS_ENABLED
        ? supabase.from("offers").select("*").eq("removed", false).eq("gym_id", gymId).order("created_at", { ascending: false })
        : Promise.resolve({ data: [], error: null }),
    ]);

  const hasReadError = Boolean(
    plansRes.error ||
      !isCompleteRead(membersRes) ||
      !isCompleteRead(membershipsRes) ||
      (canReadPayments && !isCompleteRead(paymentsRes))
  );
  const balancesUnavailable =
    !canReadPayments ||
    !isCompleteRead(paymentsRes) ||
    !isCompleteRead(membershipsRes);

  const branches = authContext.accessibleBranches;
  const rawPlans = (plansRes.data || []) as unknown as Array<{
    id: string;
    name: string;
    description?: string | null;
    price: number | string;
    duration_days: number;
    is_active: boolean;
    branch_id: string;
    created_at: string;
    branches?: { id: string; name: string } | null;
  }>;
  const rawPayments = paymentsRes.data || [];
  const rawMembers = (membersRes.data || []) as unknown as Array<{
    id: string;
    full_name: string;
    phone: string;
    branch_id: string;
    created_at?: string;
    branches?: { id?: string; name?: string } | null;
    memberships?: Array<{ id: string }> | null;
  }>;

  const selectedBranch = branches.find(
    (b) => b.id === branchContext.selectedBranchId
  );
  const branchName = selectedBranch ? selectedBranch.name : undefined;

  // 2. Compute payments per membership
  const paymentsByMembership = new Map<string, number>();
  rawPayments.forEach((p) => {
    if (
      p.membership_id &&
      (p.payment_status === "paid" || p.payment_status === "partial")
    ) {
      const current = paymentsByMembership.get(p.membership_id) || 0;
      paymentsByMembership.set(p.membership_id, current + Number(p.amount));
    }
  });

  // 3. Format and apply branch filtering to memberships using IST lifecycle & opening balance rules
  const todayIST = getTodayIST();

  interface RawPlanItem {
    id: string;
    name: string;
    price: number | string;
    duration_days: number;
  }

  interface RawMemberItem {
    id: string;
    full_name: string;
    phone: string;
    email?: string | null;
    branch_id: string;
    imported_at?: string | null;
    branches?: { name?: string } | null;
  }

  interface RawMembershipRow {
    id: string;
    member_id: string;
    branch_id?: string | null;
    plan_id: string;
    start_date: string;
    end_date: string;
    status: "active" | "expired" | "frozen" | "cancelled";
    agreed_fee?: number | string | null;
    is_imported: boolean;
    opening_paid_amount?: number | string | null;
    opening_due_amount?: number | string | null;
    notes?: string | null;
    created_at?: string | null;
    membership_plans: RawPlanItem | null;
    members: RawMemberItem | null;
  }

  const membershipRows = (membershipsRes.data || []) as unknown as RawMembershipRow[];

  const missingHistoricalMemberIds = Array.from(
    new Set(
      membershipRows
        .filter((m) => !m.members && m.member_id)
        .map((m) => m.member_id)
    )
  );
  interface HistoricalMemberRef {
    member_id: string;
    member_label: string;
    reference_code: string;
    is_transferred: boolean;
  }
  const historicalMemberRefMap = new Map<string, HistoricalMemberRef>();
  if (
    !hasReadError &&
    missingHistoricalMemberIds.length > 0 &&
    typeof supabase.rpc === "function"
  ) {
    const { data: refsData } = await supabase.rpc(
      "get_historical_financial_member_refs_v1",
      {
        p_gym_id: gymId,
        p_member_ids: missingHistoricalMemberIds,
      }
    );
    for (const ref of (refsData || []) as HistoricalMemberRef[]) {
      historicalMemberRefMap.set(ref.member_id, ref);
    }
  }

  // Plan subscriber & usage counters
  const planUsageCounts = new Map<string, number>();
  const planActiveSubscribers = new Map<string, number>();

  const formattedMemberships: MembershipItem[] = [];

  membershipRows.forEach((m) => {
    const lifecycle = classifyMembershipLifecycle({
      status: m.status,
      startDate: m.start_date,
      endDate: m.end_date,
      todayIST,
    });

    // Increment plan usage counters (upcoming or expired rows must not count as currently active subscribers)
    if (m.plan_id) {
      const currentTotal = planUsageCounts.get(m.plan_id) || 0;
      planUsageCounts.set(m.plan_id, currentTotal + 1);

      if (lifecycle.isActiveNow) {
        const currentActive = planActiveSubscribers.get(m.plan_id) || 0;
        planActiveSubscribers.set(m.plan_id, currentActive + 1);
      }
    }

    const member = m.members;
    const histRef = !member ? historicalMemberRefMap.get(m.member_id) : undefined;
    const recordBranchId = m.branch_id || member?.branch_id || "";
    if (!member && !histRef) return;

    // Strict tenant & branch authorization filtering using historical record branch when member profile is out-of-branch
    if (branchContext.selectedBranchId) {
      if (recordBranchId !== branchContext.selectedBranchId) return;
    } else if (branchContext.effectiveBranchIds.length > 0) {
      if (!branchContext.effectiveBranchIds.includes(recordBranchId)) return;
    }

    const plan = m.membership_plans;
    const planPrice = Number(plan?.price || 0);
    const paidAmount = paymentsByMembership.get(m.id) || 0;
    const financials = computeMembershipFinancials({
      isMigrated: m.is_imported,
      agreedFee: m.agreed_fee,
      openingPaidAmount: m.opening_paid_amount,
      openingDueAmount: m.opening_due_amount,
      planPrice: plan?.price ?? null,
      verifiedPaymentsTotal: paidAmount,
      memberImportedAt: member?.imported_at,
      membershipCreatedAt: m.created_at,
      membershipNotes: m.notes,
    });

    const memberCode = member
      ? `#${member.phone ? member.phone.slice(-4) : "1001"}`
      : histRef?.reference_code || "#HIST";
    const isTrial =
      planPrice === 0 || (plan?.name || "").toLowerCase().includes("trial");

    const effectiveStatus: MembershipItem["status"] =
      lifecycle.status === "expired"
        ? "expired"
        : m.status === "frozen"
          ? "frozen"
          : m.status === "cancelled"
            ? "cancelled"
            : "active";

    formattedMemberships.push({
      id: m.id,
      memberId: m.member_id,
      memberName: member?.full_name || histRef?.member_label || "Transferred Member",
      memberPhone: member?.phone || histRef?.reference_code || "",
      memberEmail: member?.email ?? null,
      branchId: recordBranchId,
      branchName:
        member?.branches?.name ||
        branches.find((b) => b.id === recordBranchId)?.name ||
        "Historical Branch",
      planId: plan?.id || "",
      planName: plan?.name || "Standard Plan",
      planPrice: financials.effectiveAgreedFee ?? planPrice,
      durationDays: Number(plan?.duration_days || 30),
      startDate: m.start_date,
      endDate: m.end_date,
      status: effectiveStatus,
      isUpcoming: lifecycle.isUpcoming,
      isBalanceKnown: balancesUnavailable || !member ? false : financials.isBalanceKnown,
      daysRemaining: lifecycle.daysLeft,
      isExpiringSoon: lifecycle.isExpiringSoon,
      totalPaid: balancesUnavailable
        ? 0
        : (financials.totalKnownPaid ?? Math.round(paidAmount * 100) / 100),
      totalDue: balancesUnavailable || !member ? null : financials.currentDue,
      notes: m.notes,
      memberCode,
      isTrial,
    });
  });

  // 4. Format detailed plans for Plans Manager
  const detailedPlans: PlanDetailItem[] = rawPlans.map((p) => {
    return {
      id: p.id,
      branchId: p.branch_id,
      branchName: p.branches?.name || "Main Branch",
      name: p.name,
      description: p.description,
      durationDays: Number(p.duration_days),
      price: Number(p.price),
      isActive: p.is_active,
      usageCount: planUsageCounts.get(p.id) || 0,
      activeSubscribersCount: planActiveSubscribers.get(p.id) || 0,
      createdAt: p.created_at,
    };
  });

  // 5. Format available plans for Renew Membership modal (active only)
  const availablePlans: MembershipPlanOption[] = detailedPlans
    .filter((p) => p.isActive)
    .map((p) => ({
      id: p.id,
      name: p.name,
      price: p.price,
      durationDays: p.durationDays,
    }));

  // 6. Format members list for Assign Membership modal
  const filteredMembersList: AssignableMember[] = rawMembers
    .filter((m) => {
      if (branchContext.selectedBranchId) {
        return m.branch_id === branchContext.selectedBranchId;
      }
      if (branchContext.effectiveBranchIds.length > 0) {
        return branchContext.effectiveBranchIds.includes(m.branch_id);
      }
      return true;
    })
    .map((m) => ({
      id: m.id,
      fullName: m.full_name,
      phone: m.phone,
      branchId: m.branch_id,
      branchName: m.branches?.name || "Main Branch",
    }));

  // 7. Extract unassigned members (strictly zero membership history ever)
  const unassignedMembersList: AssignableUnassignedMember[] = rawMembers
    .filter((m) => !m.memberships || m.memberships.length === 0)
    .filter((m) => {
      if (branchContext.selectedBranchId) {
        return m.branch_id === branchContext.selectedBranchId;
      }
      if (branchContext.effectiveBranchIds.length > 0) {
        return branchContext.effectiveBranchIds.includes(m.branch_id);
      }
      return true;
    })
    .map((m) => ({
      id: m.id,
      fullName: m.full_name,
      phone: m.phone,
      branchId: m.branch_id,
      branchName: m.branches?.name || "Main Branch",
      createdAt: m.created_at,
    }));

  const activeMembershipsCount = formattedMemberships.filter((m) => m.status === "active").length;
  const initialTab = resolveInitialMembershipsTab({
    tabParam: resolvedSearchParams.tab,
    unassignedCount: unassignedMembersList.length,
    activeCount: activeMembershipsCount,
  });

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      {hasReadError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
        >
          Unable to load complete membership or payment records right now. Try refreshing before relying on balances or subscriber counts.
        </div>
      )}
      <MembershipsClient
        gymId={gymId}
        gymName={authContext.gym.name}
        memberships={formattedMemberships}
        unassignedMembers={unassignedMembersList}
        offersUnavailable={OFFERS_ENABLED ? Boolean(offersRes.error) : false}
        canManageOffers={OFFERS_ENABLED && (authContext.role === "owner" || authContext.role === "partner")}
        offers={OFFERS_ENABLED ? (offersRes.data ?? []).map(o => ({
          id: o.id, gymId: o.gym_id, title: o.title, discountType: o.discount_type,
          discountValue: Number(o.discount_value), maxDiscountAmount: o.max_discount_amount,
          applicablePlanIds: o.applicable_plan_ids, applicableBranchIds: o.applicable_branch_ids,
          applicablePlanNames: (o.applicable_plan_ids as string[]).map(id =>
            rawPlans.find(p => p.id === id)?.name ?? "Other plan"),
          applicableBranchNames: (o.applicable_branch_ids as string[]).map(id =>
            branches.find(b => b.id === id)?.name ?? "Other branch"),
          targetAudience: o.target_audience, usageLimit: o.usage_limit, usageCount: 0,
          validFrom: o.valid_from, validUntil: o.valid_until, isActive: o.is_active, createdAt: o.created_at,
        })) : []}
        plans={availablePlans}
        detailedPlans={detailedPlans}
        branches={branches}
        membersList={filteredMembersList}
        canManagePlans={canManagePlans}
        canManageMembers={canManageMembers}
        selectedBranchId={branchContext.selectedBranchId || undefined}
        branchName={branchName}
        initialTab={initialTab}
      />
    </div>
  );
}
