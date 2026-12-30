import { createClient } from "@/lib/supabase/server";
import { fetchAllPaginatedRows, isCompleteRead } from "@/lib/supabase/paginate";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { cookies } from "next/headers";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import { hasCapability } from "@/lib/auth/capabilities";
import { getTodayIST } from "@/lib/utils";
import {
  classifyMembershipLifecycle,
  computeMembershipFinancials,
  roundMoney,
} from "@/lib/utils/membership-dues";
import {
  canRunQuickMigration,
  getQuickMigrationAuthorizedBranches,
} from "@/lib/auth/migration-access";
import { MembersTableClient, MemberListItem } from "@/components/members/members-table-client";
import { resolvePrivateStorageUrls } from "@/lib/storage/private-urls";

interface MembersPageProps {
  params: Promise<{ gymId: string }>;
  searchParams?: Promise<{ branchId?: string }>;
}

export default async function MembersPage({ params, searchParams }: MembersPageProps) {
  const [{ gymId }, resolvedSearchParams, cookieStore, authContext] = await Promise.all([
    params,
    searchParams ? searchParams : Promise.resolve({} as { branchId?: string }),
    cookies(),
    params.then(({ gymId: id }) => getAuthorizedActionContext({ gymId: id, capability: "members:view" })),
  ]);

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

  const isTrainer = authContext.role === "trainer";
  const canViewFinances = hasCapability(authContext.role, "financial:view");
  const canManageStaff = hasCapability(authContext.role, "staff:manage");

  // Prepare members, plans, and memberships queries with role-appropriate projections
  const membersPromise = isTrainer
    ? supabase
        .rpc("get_trainer_members_v1", {
          p_gym_id: gymId,
          p_branch_id: branchContext.selectedBranchId ?? null,
        })
        .then((res) => ({
          data: (
            (res.data || []) as Array<{
              id: string;
              branch_id: string;
              branch_name: string | null;
              full_name: string;
              status: string;
              avatar_url: string | null;
              joining_date: string | null;
            }>
          ).map((m) => ({
            id: m.id,
            full_name: m.full_name,
            phone: "",
            email: null,
            avatar_url: m.avatar_url,
            status: m.status,
            notes: null,
            created_at: m.joining_date || "",
            joining_date: m.joining_date,
            imported_at: null,
            user_id: null,
            branch_id: m.branch_id,
            branches: m.branch_name ? { name: m.branch_name } : null,
          })),
          error: res.error,
          truncated: false,
        }))
    : fetchAllPaginatedRows<Record<string, unknown>>(() => {
        let membersQuery = supabase
          .from("members")
          .select(
            "id, full_name, phone, email, avatar_url, status, notes, created_at, joining_date, imported_at, user_id, branch_id, branches(name)"
          )
          .order("created_at", { ascending: false })
          .order("id", { ascending: true });
        if (branchContext.selectedBranchId) {
          membersQuery = membersQuery.eq("branch_id", branchContext.selectedBranchId);
        } else if (branchContext.effectiveBranchIds.length > 0) {
          membersQuery = membersQuery.in("branch_id", branchContext.effectiveBranchIds);
        }
        return membersQuery;
      });

  const plansPromise = isTrainer
    ? Promise.resolve({ data: [], error: null })
    : (() => {
        let plansQuery = supabase
          .from("membership_plans")
          .select("id, branch_id, name, price, duration_days, branches!inner(gym_id)")
          .eq("branches.gym_id", gymId)
          .eq("is_active", true);
        if (branchContext.selectedBranchId) {
          plansQuery = plansQuery.eq("branch_id", branchContext.selectedBranchId);
        } else if (branchContext.effectiveBranchIds.length > 0) {
          plansQuery = plansQuery.in("branch_id", branchContext.effectiveBranchIds);
        }
        return plansQuery;
      })();

  const membershipsPromise = isTrainer
    ? supabase
        .rpc("get_trainer_membership_eligibility_v1", {
          p_gym_id: gymId,
          p_branch_id: branchContext.selectedBranchId ?? null,
          p_member_id: null,
        })
        .then((res) => ({
          data: (
            (res.data || []) as Array<{
              member_id: string;
              status: string;
              start_date: string | null;
              end_date: string;
              plan_name: string | null;
            }>
          ).map((ms, idx) => ({
            id: `trainer-ms-${idx}`,
            member_id: ms.member_id,
            start_date: ms.start_date || "",
            end_date: ms.end_date,
            status: ms.status,
            agreed_fee: null,
            opening_paid_amount: null,
            opening_due_amount: null,
            notes: null,
            created_at: null,
            membership_plans: ms.plan_name ? { name: ms.plan_name, price: 0, duration_days: 30 } : null,
          })),
          error: res.error,
          truncated: false,
        }))
    : fetchAllPaginatedRows<Record<string, unknown>>(() => {
        let membershipsQuery = supabase
          .from("memberships")
          .select(
            "id, member_id, start_date, end_date, status, agreed_fee, is_imported, opening_paid_amount, opening_due_amount, notes, created_at, membership_plans(name, price, duration_days)"
          )
          .in("status", ["active", "expired", "frozen", "cancelled"])
          .order("end_date", { ascending: false })
          .order("id", { ascending: true });
        if (branchContext.selectedBranchId) {
          membershipsQuery = membershipsQuery.eq("branch_id", branchContext.selectedBranchId);
        } else if (branchContext.effectiveBranchIds.length > 0) {
          membershipsQuery = membershipsQuery.in("branch_id", branchContext.effectiveBranchIds);
        }
        return membershipsQuery;
      });

  const paymentsPromise = !canViewFinances
    ? Promise.resolve({
        data: [] as Array<{
          id?: string;
          membership_id?: string | null;
          amount?: number | string | null;
          payment_status?: string | null;
        }>,
        error: null,
        truncated: false,
        pagesFetched: 0,
      })
    : fetchAllPaginatedRows<{
        id: string;
        membership_id: string | null;
        amount: number | string;
        payment_status: string;
      }>(() => {
        let paymentsQuery = supabase
          .from("payments")
          .select("id, membership_id, amount, payment_status")
          .eq("gym_id", gymId)
          .order("id", { ascending: true });
        if (branchContext.selectedBranchId) {
          paymentsQuery = paymentsQuery.eq("branch_id", branchContext.selectedBranchId);
        } else if (branchContext.effectiveBranchIds.length > 0) {
          paymentsQuery = paymentsQuery.in("branch_id", branchContext.effectiveBranchIds);
        }
        return paymentsQuery;
      });

  const invitesPromise = canManageStaff
    ? supabase
        .from("invitations")
        .select("member_id, status")
        .eq("gym_id", gymId)
        .eq("role", "member")
        .eq("status", "pending")
    : Promise.resolve({ data: [], error: null });

  // Fetch plans, invites, members, memberships, and payments in parallel
  const [plansRes, invitesRes, membersRes, membershipsRes, paymentsRes] =
    await Promise.all([
      plansPromise,
      invitesPromise,
      membersPromise,
      membershipsPromise,
      paymentsPromise,
    ]);

  const hasMemberReadError = Boolean(
    plansRes.error ||
      !isCompleteRead(membersRes) ||
      !isCompleteRead(membershipsRes) ||
      (canViewFinances && !isCompleteRead(paymentsRes))
  );
  const financialDuesUnavailable =
    !canViewFinances ||
    !isCompleteRead(paymentsRes) ||
    !isCompleteRead(membershipsRes);

  const branches = authContext.accessibleBranches;
  const quickImportBranches = getQuickMigrationAuthorizedBranches(authContext);
  const canQuickImport = canRunQuickMigration(authContext);
  const plans = plansRes.data || [];
  const invites = invitesRes.data || [];

  const selectedBranch = branches.find((b) => b.id === branchContext.selectedBranchId);
  const branchId = selectedBranch?.id || (branches.length === 1 ? branches[0]?.id || "" : "");

  const allMembers = membersRes.data || [];
  const memberships = membershipsRes.data || [];
  const allPayments = paymentsRes.data || [];

  const paidByMembership = new Map<string, number>();
  allPayments.forEach((p) => {
    if (
      p.membership_id &&
      (p.payment_status === "paid" || p.payment_status === "partial")
    ) {
      paidByMembership.set(
        p.membership_id,
        (paidByMembership.get(p.membership_id) || 0) + Number(p.amount || 0)
      );
    }
  });

  interface MembershipContract {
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
    membership_plans?: { name?: string; price?: number | string; duration_days?: number } | null;
  }

  const todayIST = getTodayIST();
  const membershipContractsByMember = new Map<string, MembershipContract[]>();
  (memberships as unknown as MembershipContract[]).forEach((m) => {
    const existing = membershipContractsByMember.get(m.member_id) || [];
    existing.push(m);
    membershipContractsByMember.set(m.member_id, existing);
  });

  function contractPriority(c: MembershipContract): number {
    const lifecycle = classifyMembershipLifecycle({
      status: c.status,
      startDate: c.start_date,
      endDate: c.end_date,
      todayIST,
    });
    if (lifecycle.status === "active" || lifecycle.status === "expiring") return 1;
    if (lifecycle.status === "upcoming") return 2;
    if (lifecycle.status === "expired") return 3;
    return 4;
  }

  interface MemberInvite {
    member_id?: string | null;
  }

  const inviteMap = new Map<string, MemberInvite>();
  (invites as unknown as MemberInvite[]).forEach((inv) => {
    if (inv.member_id) inviteMap.set(inv.member_id, inv);
  });

  const canManageMembers = hasCapability(authContext.role, "members:manage");
  const canViewFinancials =
    hasCapability(authContext.role, "financial:view") ||
    hasCapability(authContext.role, "payments:record");

  const avatarSignedMap = await resolvePrivateStorageUrls(
    "member-avatars",
    allMembers.map((m) => (m as { avatar_url?: string | null }).avatar_url)
  );

  const tableMembers: MemberListItem[] = allMembers.map((m) => {
    const memberRecord = m as unknown as {
      id: string;
      full_name: string;
      phone: string;
      email: string | null;
      avatar_url?: string | null;
      status: string;
      notes?: string | null;
      created_at: string;
      joining_date?: string | null;
      imported_at?: string | null;
      user_id: string | null;
      branch_id?: string;
      branches?: { name?: string } | null;
    };
    const memberContracts = [...(membershipContractsByMember.get(memberRecord.id) || [])].sort(
      (a, b) => {
        const diff = contractPriority(a) - contractPriority(b);
        if (diff !== 0) return diff;
        return String(b.end_date).localeCompare(String(a.end_date));
      }
    );
    const primaryContract = memberContracts[0];
    let activePlan = null;
    let outstandingDues: number | null = null;
    let isBalanceKnown = false;
    let hasUnknownBalanceContract = false;

    if (primaryContract) {
      const lifecycle = classifyMembershipLifecycle({
        status: primaryContract.status,
        startDate: primaryContract.start_date,
        endDate: primaryContract.end_date,
        todayIST,
      });
      const planName = primaryContract.membership_plans?.name || "Standard Plan";
      const durationDays = Number(primaryContract.membership_plans?.duration_days || 30);
      const isTrial =
        durationDays <= 14 || planName.toLowerCase().includes("trial");

      activePlan = {
        name: planName,
        startDate: primaryContract.start_date,
        endDate: primaryContract.end_date,
        daysLeft: lifecycle.daysLeft,
        isExpired: lifecycle.isExpired || primaryContract.status === "cancelled",
        isExpiringSoon: lifecycle.isExpiringSoon,
        isUpcoming: lifecycle.isUpcoming,
        isTrial,
      };

      if (financialDuesUnavailable) {
        isBalanceKnown = false;
        outstandingDues = null;
      } else {
        // Aggregate known dues across active, expired, and frozen contracts (cancelled excluded).
        let knownPositiveDuesSum = 0;
        let hasKnownContract = false;
        let hasUnknownContract = false;

        for (const contract of memberContracts) {
          if (contract.status === "cancelled") continue;
          const financials = computeMembershipFinancials({
            isMigrated: contract.is_imported,
            agreedFee: contract.agreed_fee,
            openingPaidAmount: contract.opening_paid_amount,
            openingDueAmount: contract.opening_due_amount,
            planPrice: contract.membership_plans?.price ?? null,
            verifiedPaymentsTotal: paidByMembership.get(contract.id) || 0,
            memberImportedAt: memberRecord.imported_at,
            membershipCreatedAt: contract.created_at,
            membershipNotes: contract.notes,
          });
          if (financials.isBalanceKnown && financials.currentDue !== null) {
            hasKnownContract = true;
            knownPositiveDuesSum += financials.currentDue;
          } else {
            hasUnknownContract = true;
          }
        }

        hasUnknownBalanceContract = hasUnknownContract;
        if (hasKnownContract && knownPositiveDuesSum > 0) {
          isBalanceKnown = true;
          outstandingDues = roundMoney(knownPositiveDuesSum);
        } else if (hasUnknownContract) {
          isBalanceKnown = false;
          outstandingDues = null;
        } else {
          isBalanceKnown = true;
          outstandingDues = 0;
        }
      }
    }

    const branch = memberRecord.branches;

    return {
      id: memberRecord.id,
      fullName: memberRecord.full_name,
      phone: memberRecord.phone,
      email: memberRecord.email,
      avatarUrl:
        (memberRecord.avatar_url
          ? avatarSignedMap.get(memberRecord.avatar_url)
          : undefined) ?? null,
      status: memberRecord.status as "active" | "inactive" | "suspended",
      notes: memberRecord.notes ?? null,
      createdAt: memberRecord.created_at,
      joiningDate: memberRecord.joining_date ?? null,
      userId: memberRecord.user_id,
      branchId: memberRecord.branch_id || branchId,
      branchName: branch?.name || "Main Branch",
      activePlan,
      outstandingDues: canViewFinancials ? outstandingDues : undefined,
      isBalanceKnown: canViewFinancials ? isBalanceKnown : undefined,
      hasUnknownBalanceContract: canViewFinancials ? hasUnknownBalanceContract : undefined,
      hasPendingInvite: inviteMap.has(memberRecord.id),
    };
  });

  return (
    <div className="max-w-7xl mx-auto text-foreground space-y-4">
      {hasMemberReadError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive-border bg-destructive-bg px-4 py-3 text-xs font-semibold text-destructive-foreground"
        >
          Unable to load complete member or financial records right now. Try refreshing before relying on counts or balances.
        </div>
      )}
      <MembersTableClient
        gymId={gymId}
        branchId={branchId}
        members={tableMembers}
        branches={(branches || []).map((b) => ({ id: b.id, name: b.name }))}
        quickImportBranches={quickImportBranches.map((b) => ({ id: b.id, name: b.name }))}
        plans={(plans || []).map((p) => ({
          id: p.id,
          branchId: (p as { branch_id?: string | null }).branch_id ?? null,
          name: p.name,
          price: Number(p.price),
          durationDays: p.duration_days,
        }))}
        permissions={{
          canManageMembers,
          canQuickImport,
          canViewFinancials,
        }}
      />
    </div>
  );
}
