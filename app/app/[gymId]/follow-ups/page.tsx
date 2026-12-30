import { isCompleteRead } from "@/lib/supabase/paginate";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { cookies } from "next/headers";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import { getTodayIST } from "@/lib/utils";
import {
  classifyMembershipLifecycle,
  computeMembershipFinancials,
  roundMoney,
} from "@/lib/utils/membership-dues";
import {
  SCRIPT_CATEGORY_LABELS,
  type FollowUpScriptCategory,
  type FollowUpScriptItem,
} from "@/lib/follow-ups/scripts";
import {
  FollowUpsClient,
  type FollowUpActivityRecord,
  type FollowUpMember,
  type FollowUpStateRecord,
} from "@/components/follow-ups/follow-ups-client";

interface FollowUpsPageProps {
  params: Promise<{ gymId: string }>;
  searchParams?: Promise<{ branchId?: string }>;
}

function formatShortDate(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return "-";
  const [, m, d] = dateStr.split("-").map(Number);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${d} ${months[m - 1] || ""}`.trim();
}

export default async function FollowUpsPage({
  params,
  searchParams,
}: FollowUpsPageProps) {
  const [{ gymId }, resolvedSearchParams, cookieStore, authContext] =
    await Promise.all([
      params,
      searchParams
        ? searchParams
        : Promise.resolve({} as { branchId?: string }),
      cookies(),
      params.then(({ gymId: id }) =>
        getAuthorizedActionContext({ gymId: id, capability: "members:view" })
      ),
    ]);

  const canRecordPayments = hasCapability(authContext.role, "payments:record");
  const canManageMembers = hasCapability(authContext.role, "members:manage");
  const canAccessFollowUpPersistence =
    canManageMembers && authContext.role !== "trainer";
  const canViewFinancials =
    hasCapability(authContext.role, "financial:view") || canRecordPayments;
  const canCustomizeScripts =
    authContext.role === "owner" ||
    authContext.role === "partner" ||
    authContext.role === "manager";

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

  // Prepare core queries with branch filtering
  let membersQuery = supabase
    .from("members")
    .select("id, full_name, phone, email, status, branch_id, imported_at, branches(id, name)", { count: "exact" })
    .order("full_name");

  let membershipsQuery = supabase
    .from("memberships")
    .select(
      "id, member_id, plan_id, start_date, end_date, status, agreed_fee, is_imported, opening_paid_amount, opening_due_amount, notes, created_at, membership_plans(id, name, price, duration_days)", { count: "exact" }
    )
    .neq("status", "cancelled");

  let plansQuery = supabase
    .from("membership_plans")
    .select("id, branch_id, name, price, duration_days, branches!inner(gym_id)")
    .eq("branches.gym_id", gymId)
    .eq("is_active", true);

  let statesQuery = supabase
    .from("follow_up_states")
    .select(
      "member_id, branch_id, status, last_channel, last_outcome, last_note, next_follow_up_date, promise_date, promise_amount, last_activity_at, updated_by"
    )
    .eq("gym_id", gymId);

  let activitiesQuery = supabase
    .from("follow_up_activities")
    .select(
      "id, member_id, branch_id, membership_id, event_type, channel, outcome, note, next_follow_up_date, promise_date, promise_amount, recorded_by, created_at"
    )
    .eq("gym_id", gymId)
    .order("created_at", { ascending: false })
    .limit(150);

  const scriptsQuery = supabase
    .from("follow_up_scripts")
    .select("id, script_key, category, title, template, is_active")
    .eq("gym_id", gymId)
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  if (branchContext.selectedBranchId) {
    membersQuery = membersQuery.eq("branch_id", branchContext.selectedBranchId);
    membershipsQuery = membershipsQuery.eq("branch_id", branchContext.selectedBranchId);
    plansQuery = plansQuery.eq("branch_id", branchContext.selectedBranchId);
    statesQuery = statesQuery.eq("branch_id", branchContext.selectedBranchId);
    activitiesQuery = activitiesQuery.eq("branch_id", branchContext.selectedBranchId);
  } else if (branchContext.effectiveBranchIds.length > 0) {
    membersQuery = membersQuery.in("branch_id", branchContext.effectiveBranchIds);
    membershipsQuery = membershipsQuery.in("branch_id", branchContext.effectiveBranchIds);
    plansQuery = plansQuery.in("branch_id", branchContext.effectiveBranchIds);
    statesQuery = statesQuery.in("branch_id", branchContext.effectiveBranchIds);
    activitiesQuery = activitiesQuery.in("branch_id", branchContext.effectiveBranchIds);
  }

  const paymentsPromise = canViewFinancials
    ? (() => {
        let q = supabase
          .from("payments")
          .select("id, member_id, membership_id, amount, payment_status, payment_date", { count: "exact" })
          .eq("gym_id", gymId)
          .in("payment_status", ["paid", "partial"]);
        if (branchContext.selectedBranchId) {
          q = q.eq("branch_id", branchContext.selectedBranchId);
        } else if (branchContext.effectiveBranchIds.length > 0) {
          q = q.in("branch_id", branchContext.effectiveBranchIds);
        }
        return q;
      })()
    : Promise.resolve({
        data: [] as Array<{
          id: string;
          member_id: string;
          membership_id: string | null;
          amount: number | string;
          payment_status: string;
          payment_date: string;
        }>,
        error: null,
      });

  const statesPromise = canAccessFollowUpPersistence
    ? statesQuery
    : Promise.resolve({
        data: [] as Array<{
          member_id: string;
          branch_id: string;
          status: string;
          last_channel: string | null;
          last_outcome: string | null;
          last_note: string | null;
          next_follow_up_date: string | null;
          promise_date: string | null;
          promise_amount: number | string | null;
          last_activity_at: string | null;
          updated_by: string | null;
        }>,
        error: null,
      });

  const activitiesPromise = canAccessFollowUpPersistence
    ? activitiesQuery
    : Promise.resolve({
        data: [] as Array<{
          id: string;
          member_id: string;
          branch_id: string;
          membership_id: string | null;
          event_type: string;
          channel: string;
          outcome: string;
          note: string | null;
          next_follow_up_date: string | null;
          promise_date: string | null;
          promise_amount: number | string | null;
          recorded_by: string | null;
          created_at: string;
        }>,
        error: null,
      });

  const scriptsPromise = canAccessFollowUpPersistence
    ? scriptsQuery
    : Promise.resolve({
        data: [] as Array<{
          id: string;
          script_key: string | null;
          category: string;
          title: string;
          template: string;
          is_active: boolean;
        }>,
        error: null,
      });

  const staffProfilesPromise = canAccessFollowUpPersistence
    ? supabase
        .from("gym_users")
        .select("user_id, profiles(id, full_name)")
        .eq("gym_id", gymId)
    : Promise.resolve({
        data: [] as Array<{
          user_id: string | null;
          profiles: { id?: string; full_name?: string | null } | null;
        }>,
        error: null,
      });

  const [
    membershipsRes,
    membersRes,
    plansRes,
    paymentsRes,
    statesRes,
    activitiesRes,
    scriptsRes,
    staffProfilesRes,
  ] = await Promise.all([
    membershipsQuery,
    membersQuery,
    plansQuery,
    paymentsPromise,
    statesPromise,
    activitiesPromise,
    scriptsPromise,
    staffProfilesPromise,
  ]);

  const rawMembers = membersRes.data || [];
  const rawMemberships = membershipsRes.data || [];
  const rawPlans = plansRes.data || [];
  const hasFinancialQueryError = !isCompleteRead(paymentsRes) || !isCompleteRead(membershipsRes) || !isCompleteRead(membersRes);
  const rawPayments = hasFinancialQueryError ? [] : paymentsRes.data ?? [];
  const hasFollowUpReadError = Boolean(
    hasFinancialQueryError || plansRes.error
  );

  if (statesRes.error || activitiesRes.error || scriptsRes.error) {
    return <p role="alert">Follow-up history is unavailable. Reload before recording new activity.</p>;
  }
  const dbPersistenceReady = true;
  const rawStates = dbPersistenceReady ? statesRes.data || [] : [];
  const rawActivities = dbPersistenceReady ? activitiesRes.data || [] : [];
  const rawCustomScripts = dbPersistenceReady ? scriptsRes.data || [] : [];

  // Resolve actor names for recorded activities using staff profiles loaded in parallel
  const actorNameMap = new Map<string, string>();
  if (authContext.userId && authContext.profile?.full_name) {
    actorNameMap.set(authContext.userId, authContext.profile.full_name);
  }
  for (const su of staffProfilesRes.data || []) {
    const prof = su.profiles as unknown as { id?: string; full_name?: string | null } | null;
    if (su.user_id && prof?.full_name) {
      actorNameMap.set(su.user_id, prof.full_name);
    }
  }
  const missingActorIds = Array.from(
    new Set(
      rawActivities
        .map((a) => a.recorded_by as string | null)
        .filter((id): id is string => Boolean(id) && !actorNameMap.has(id as string))
    )
  );
  if (missingActorIds.length > 0) {
    const { data: profilesData } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", missingActorIds);
    (profilesData || []).forEach((p) => {
      if (p.id && p.full_name) actorNameMap.set(p.id, p.full_name);
    });
  }

  const todayStr = getTodayIST();
  const stateByMemberId = new Map<string, FollowUpStateRecord>();
  rawStates.forEach((s) => {
    stateByMemberId.set(s.member_id, {
      memberId: s.member_id,
      status: s.status,
      lastChannel: s.last_channel,
      lastOutcome: s.last_outcome,
      lastNote: s.last_note,
      nextFollowUpDate: s.next_follow_up_date,
      promiseDate: s.promise_date,
      promiseAmount:
        canViewFinancials && s.promise_amount !== null && s.promise_amount !== undefined
          ? Number(s.promise_amount)
          : null,
      lastActivityAt: s.last_activity_at,
    });
  });

  // Map confirmed payments by membership_id (financial roles only)
  const paymentSumByMembership = new Map<string, number>();
  if (canViewFinancials) {
    rawPayments.forEach((p) => {
      const amt = Number(p.amount) || 0;
      if (p.membership_id) {
        paymentSumByMembership.set(
          p.membership_id,
          (paymentSumByMembership.get(p.membership_id) || 0) + amt
        );
      }
    });
  }

  const membersMap = new Map(rawMembers.map((m) => [m.id, m]));

  interface MembershipRow {
    id: string;
    member_id: string;
    plan_id: string;
    start_date: string;
    end_date: string;
    status: string;
    agreed_fee?: number | string | null;
    is_imported: boolean;
    opening_paid_amount?: number | string | null;
    opening_due_amount?: number | string | null;
    notes?: string | null;
    created_at: string;
    membership_plans?: {
      id?: string;
      name?: string;
      price?: number;
      duration_days?: number;
    } | null;
  }

  const membershipsByMember = new Map<string, MembershipRow[]>();
  (rawMemberships as unknown as MembershipRow[]).forEach((m) => {
    if (!membersMap.has(m.member_id)) return;
    const list = membershipsByMember.get(m.member_id) || [];
    list.push(m);
    membershipsByMember.set(m.member_id, list);
  });

  const followUpMembers: FollowUpMember[] = [];

  rawMembers.forEach((member) => {
    const memberMemberships = membershipsByMember.get(member.id);
    if (!memberMemberships || memberMemberships.length === 0) {
      return;
    }

    // Most relevant contract: active now first, then expired, then upcoming
    const sortedMemberships = [...memberMemberships].sort((a, b) => {
      const aActiveNow =
        a.status === "active" && a.start_date <= todayStr && a.end_date >= todayStr;
      const bActiveNow =
        b.status === "active" && b.start_date <= todayStr && b.end_date >= todayStr;
      if (aActiveNow !== bActiveNow) return aActiveNow ? -1 : 1;
      if (a.status === "active" && b.status !== "active") return -1;
      if (b.status === "active" && a.status !== "active") return 1;
      return b.end_date.localeCompare(a.end_date);
    });

    const m = sortedMemberships[0];
    const planName = m.membership_plans?.name || "Standard Plan";
    const isTrial = planName.toLowerCase().includes("trial");
    const memberImportedAt = (member as { imported_at?: string | null }).imported_at;

    let effectiveAgreedPrice = 0;
    let effectiveTotalPaid = 0;
    let isBalanceKnown = false;
    let hasUnknownDueContract = false;
    let unpaidBalance = 0;

    if (canViewFinancials && !hasFinancialQueryError) {
      const primaryFinancials = computeMembershipFinancials({
        isMigrated: m.is_imported,
        agreedFee: m.agreed_fee,
        openingPaidAmount: m.opening_paid_amount,
        openingDueAmount: m.opening_due_amount,
        planPrice: m.membership_plans?.price ?? null,
        verifiedPaymentsTotal: paymentSumByMembership.get(m.id) || 0,
        memberImportedAt,
        membershipCreatedAt: m.created_at,
        membershipNotes: m.notes,
      });

      let knownDuesSum = 0;
      let hasKnownDueContract = false;
      let totalPaidAcrossContracts = 0;

      for (const contract of sortedMemberships) {
        const f = computeMembershipFinancials({
          isMigrated: contract.is_imported,
          agreedFee: contract.agreed_fee,
          openingPaidAmount: contract.opening_paid_amount,
          openingDueAmount: contract.opening_due_amount,
          planPrice: contract.membership_plans?.price ?? null,
          verifiedPaymentsTotal: paymentSumByMembership.get(contract.id) || 0,
          memberImportedAt,
          membershipCreatedAt: contract.created_at,
          membershipNotes: contract.notes,
        });
        if (f.totalKnownPaid !== null) {
          totalPaidAcrossContracts += f.totalKnownPaid;
        }
        if (f.isBalanceKnown && f.currentDue !== null) {
          hasKnownDueContract = true;
          knownDuesSum += f.currentDue;
        } else {
          hasUnknownDueContract = true;
        }
      }

      effectiveAgreedPrice =
        primaryFinancials.effectiveAgreedFee ??
        Number(m.membership_plans?.price || 0);
      effectiveTotalPaid = roundMoney(totalPaidAcrossContracts);
      isBalanceKnown =
        (hasKnownDueContract && knownDuesSum > 0) || !hasUnknownDueContract;
      unpaidBalance = hasKnownDueContract ? roundMoney(knownDuesSum) : 0;
    }

    const endDate = m.end_date;
    const startDate = m.start_date;
    const primaryLifecycle = classifyMembershipLifecycle({
      status: m.status,
      startDate,
      endDate,
      todayIST: todayStr,
    });
    const isUpcoming = primaryLifecycle.isUpcoming;
    const diffDays = primaryLifecycle.daysLeft;
    const daysSinceStart = Math.max(0, -primaryLifecycle.daysUntilStart);
    const isFrozen = m.status === "frozen";

    const isActiveNow = primaryLifecycle.isActiveNow;
    const followUpState = stateByMemberId.get(member.id) || null;
    const hasOpenPromise = Boolean(
      followUpState?.status === "promised" && followUpState?.promiseDate
    );

    // Strictly separate payment-due eligibility from renewal eligibility:
    // Frozen contracts with confirmed dues qualify for payment follow-ups ONLY,
    // never for expiry/overdue/renewal reminders.
    const isExpiring = !isFrozen && isActiveNow && primaryLifecycle.isExpiringSoon;
    const isPending = canViewFinancials && isBalanceKnown && unpaidBalance > 0;
    const isOverdue = !isFrozen && !isUpcoming && primaryLifecycle.isExpired;
    const isTrialEnding = !isFrozen && isActiveNow && isTrial && diffDays >= 0 && diffDays <= 3;

    if (!isExpiring && !isPending && !isOverdue && !isTrialEnding && !hasOpenPromise) {
      return;
    }

    const daysOverdue =
      !isFrozen && !isUpcoming && diffDays < 0
        ? Math.abs(diffDays)
        : isPending
          ? daysSinceStart
          : 0;

    const branchName =
      (member.branches as unknown as { name?: string })?.name || "Main Branch";

    followUpMembers.push({
      id: member.id,
      memberId: member.id,
      membershipId: m.id,
      code: "",
      fullName: member.full_name,
      phone: member.phone || "",
      email: member.email || null,
      branchId: member.branch_id,
      branchName,
      planId: m.plan_id,
      planName,
      planPrice: effectiveAgreedPrice,
      totalPaid: effectiveTotalPaid,
      dueAmount: unpaidBalance,
      isBalanceKnown,
      hasUnknownBalanceContract: hasUnknownDueContract,
      endDate,
      formattedEndDate: formatShortDate(endDate),
      startDate,
      formattedStartDate: formatShortDate(startDate),
      daysDiff: diffDays,
      daysOverdue,
      isExpiring,
      isPending,
      isOverdue,
      isTrialEnding,
      isTrial,
      membershipStatus: m.status,
      followUpState,
    });
  });

  const serializedPlans = rawPlans.map((p) => ({
    id: p.id,
    branchId: (p as { branch_id?: string | null }).branch_id ?? null,
    name: p.name,
    price: canViewFinancials ? Number(p.price) || 0 : 0,
    durationDays: Number(p.duration_days) || 30,
  }));

  const branches = authContext.accessibleBranches.map((b) => ({
    id: b.id,
    name: b.name,
  }));

  const allMembersForPayment = rawMembers.map((m) => ({
    id: m.id,
    fullName: m.full_name,
    phone: m.phone || "",
    branchId: m.branch_id,
  }));

  const persistedActivities: FollowUpActivityRecord[] = rawActivities.map((act) => {
    const memberObj = membersMap.get(act.member_id);
    return {
      id: act.id,
      memberId: act.member_id,
      memberName: memberObj?.full_name || "Gym Member",
      branchId: act.branch_id,
      eventType: act.event_type === "initiated" ? "initiated" : "outcome_logged",
      channel: act.channel,
      outcome: act.outcome,
      note: act.note,
      nextFollowUpDate: act.next_follow_up_date,
      promiseDate: act.promise_date,
      promiseAmount:
        canViewFinancials && act.promise_amount !== null && act.promise_amount !== undefined
          ? Number(act.promise_amount)
          : null,
      recordedByName:
        (act.recorded_by && actorNameMap.get(act.recorded_by)) || "Staff",
      createdAt: act.created_at,
    };
  });

  const persistedCustomScripts: FollowUpScriptItem[] = rawCustomScripts.map((s) => {
    const category = (
      s.category in SCRIPT_CATEGORY_LABELS ? s.category : "general"
    ) as FollowUpScriptCategory;
    return {
      id: s.id,
      key: s.script_key || `custom_${s.id}`,
      title: s.title,
      category,
      categoryLabel: SCRIPT_CATEGORY_LABELS[category],
      template: s.template,
      isDefault: false,
      isActive: Boolean(s.is_active),
    };
  });

  return (
    <div className="max-w-7xl mx-auto space-y-4">
      {hasFollowUpReadError && (
        <div
          role="alert"
          className="rounded-[14px] border border-destructive-border bg-destructive-bg px-4 py-3 text-xs font-semibold text-destructive-foreground"
        >
          Unable to load complete follow-up queue or payment balances right now. Balance calculations are paused until reload.
        </div>
      )}
      <FollowUpsClient
        gymId={gymId}
        gymName={authContext.gym.name || "Gym"}
        todayStr={todayStr}
        members={followUpMembers}
        allMembersForPayment={allMembersForPayment}
        plans={serializedPlans}
        branches={branches}
        initialBranchId={branchContext.selectedBranchId ?? "all"}
        canSelectAllBranches={branchContext.canSelectAll}
        canRecordPayments={canRecordPayments}
        canManageMembers={canManageMembers}
        canViewFinancials={canViewFinancials}
        balancesUnavailable={hasFinancialQueryError}
        canCustomizeScripts={canCustomizeScripts}
        dbPersistenceReady={dbPersistenceReady}
        initialActivities={persistedActivities}
        initialCustomScripts={persistedCustomScripts}
      />
    </div>
  );
}
