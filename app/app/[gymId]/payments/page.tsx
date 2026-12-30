import { isCompleteRead } from "@/lib/supabase/paginate";
import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { hasCapability } from "@/lib/auth/capabilities";
import { cookies } from "next/headers";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import { getTodayIST } from "@/lib/utils";
import { computeMembershipFinancials } from "@/lib/utils/membership-dues";
import {
  buildVerifiedPaidByMembership,
  computeOpeningBalancesRecoveryMetrics,
  deriveOpeningBalancesLifecycleState,
  isAuthoritativeImportedContract,
  type MigratedBalanceRow,
  type OpeningBalancesLifecycleState,
} from "@/lib/payments/migrated-balances";
import { PaymentsLedgerClient, PaymentLedgerItem } from "@/components/payments/payments-ledger-client";
import {
  resolvePrivateStorageUrls,
  resolveSinglePrivateStorageUrl,
} from "@/lib/storage/private-urls";

interface PaymentsPageProps {
  params: Promise<{ gymId: string }>;
  searchParams?: Promise<{ branchId?: string; memberId?: string; view?: string }>;
}

function extractUtrFromNotes(notes?: string | null): string | null {
  if (!notes) return null;
  const match = notes.match(/utr[:\s#-]+([A-Za-z0-9_-]+)/i);
  return match && match[1] ? match[1].trim() : null;
}

function extractProofUrlFromNotes(notes?: string | null): string | null {
  if (!notes) return null;
  const match = notes.match(/https?:\/\/[^\s"',)]+/i);
  if (match) {
    const url = match[0];
    if (url.match(/\.(jpeg|jpg|png|webp|gif)/i) || url.includes("/storage/")) {
      return url;
    }
  }
  return null;
}

export default async function PaymentsPage({ params, searchParams }: PaymentsPageProps) {
  const [{ gymId }, resolvedSearchParams, cookieStore, authContext] = await Promise.all([
    params,
    searchParams
      ? searchParams
      : Promise.resolve({} as { branchId?: string; memberId?: string; view?: string }),
    cookies(),
    params.then(({ gymId: id }) => getAuthorizedActionContext({ gymId: id, capability: "payments:record" })),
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

  // Check whether role is authorized for gym-wide ledger reads (owner, partner, manager)
  const canViewLedger =
    hasCapability(authContext.role, "financial:view") ||
    hasCapability(authContext.role, "payments:manage");
  const canManageMembers = hasCapability(authContext.role, "members:manage");

  // Prepare active members & payments queries filtered by branch context
  let membersQuery = supabase
    .from("members")
    .select("id, full_name, phone, branch_id, avatar_url")
    .eq("status", "active")
    .order("full_name");

  if (branchContext.selectedBranchId) {
    membersQuery = membersQuery.eq("branch_id", branchContext.selectedBranchId);
  } else if (branchContext.effectiveBranchIds.length > 0) {
    membersQuery = membersQuery.in("branch_id", branchContext.effectiveBranchIds);
  }

  let paymentsQuery = supabase
    .from("payments")
    .select(
      "id, member_id, membership_id, amount, payment_method, payment_status, payment_date, notes, created_by, created_at, verified_by, verified_at, members(id, full_name, phone, email, branch_id, avatar_url, imported_at), branches(name, address, city), memberships(id, start_date, end_date, agreed_fee, is_imported, opening_paid_amount, opening_due_amount, notes, created_at, membership_plans(name, price))", { count: "exact" }
    )
    .eq("gym_id", gymId)
    .order("payment_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (branchContext.selectedBranchId) {
    paymentsQuery = paymentsQuery.eq("branch_id", branchContext.selectedBranchId);
  } else if (branchContext.effectiveBranchIds.length > 0) {
    paymentsQuery = paymentsQuery.in("branch_id", branchContext.effectiveBranchIds);
  }

  let membershipsQuery = supabase
    .from("memberships")
    .select(
      "id, member_id, branch_id, start_date, end_date, status, is_imported, agreed_fee, opening_paid_amount, opening_due_amount, notes, created_at, membership_plans(name, price)",
      { count: "exact" }
    )
    .eq("gym_id", gymId)
    .neq("status", "cancelled")
    .order("start_date", { ascending: true });

  if (branchContext.selectedBranchId) {
    membershipsQuery = membershipsQuery.eq("branch_id", branchContext.selectedBranchId);
  } else if (branchContext.effectiveBranchIds.length > 0) {
    membershipsQuery = membershipsQuery.in("branch_id", branchContext.effectiveBranchIds);
  }

  // Lightweight authorized RLS count query (skipped completely for restricted !canViewLedger staff)
  const authorizedImportedCountPromise = canViewLedger
    ? supabase
        .from("memberships")
        .select("id", { count: "exact", head: true })
        .eq("gym_id", gymId)
        .eq("is_imported", true)
        .neq("status", "cancelled")
    : Promise.resolve({ count: 0, error: null });

  // Execute all payments queries concurrently in parallel (skip full payments ledger for restricted staff)
  const staffContractsPromise =
    !canViewLedger && typeof supabase.rpc === "function"
      ? supabase.rpc("get_staff_payment_contracts_v1", {
          p_gym_id: gymId,
          p_branch_id: branchContext.selectedBranchId ?? null,
        })
      : Promise.resolve({ data: null, error: null });

  const [
    membersRes,
    paymentsRes,
    membershipsRes,
    gymDetailsRes,
    staffUsersRes,
    staffContractsRes,
    authorizedImportedCountRes,
  ] = await Promise.all([
    membersQuery,
    canViewLedger
      ? paymentsQuery
      : Promise.resolve({ data: [], error: null }),
    canViewLedger
      ? membershipsQuery
      : Promise.resolve({ data: [], error: null }),
    supabase
      .from("gyms")
      .select("name, phone, email, address, logo_url")
      .eq("id", gymId)
      .maybeSingle(),
    supabase
      .from("gym_users")
      .select("user_id, role, profiles(id, full_name)")
      .eq("gym_id", gymId),
    staffContractsPromise,
    authorizedImportedCountPromise,
  ]);

  const hasLedgerError = Boolean(
    membersRes.error ||
      !isCompleteRead(paymentsRes) ||
      (canViewLedger && !isCompleteRead(membershipsRes))
  );

  const gym = authContext.gym;
  const gymDetails = gymDetailsRes.data;
  const branches = authContext.accessibleBranches;

  const members = membersRes.data || [];
  const allPayments = hasLedgerError ? [] : paymentsRes.data ?? [];

  const missingHistoricalMemberIds = Array.from(
    new Set(
      allPayments
        .filter((p) => !p.members && p.member_id)
        .map((p) => p.member_id)
    )
  );

  interface HistoricalMemberRef {
    member_id: string;
    member_label: string;
    reference_code: string;
    is_transferred: boolean;
  }

  const rawAvatarPaths = [
    ...members.map((m) => m.avatar_url),
    ...allPayments.map((p) => {
      const mem = p.members as unknown as { avatar_url?: string | null } | null;
      return mem?.avatar_url;
    }),
  ];

  const shouldFetchHistoricalRefs =
    canViewLedger &&
    !hasLedgerError &&
    missingHistoricalMemberIds.length > 0 &&
    typeof supabase.rpc === "function";

  const [historicalRefsRes, gymLogoUrl, avatarSignedMap] = await Promise.all([
    shouldFetchHistoricalRefs
      ? supabase.rpc("get_historical_financial_member_refs_v1", {
          p_gym_id: gymId,
          p_member_ids: missingHistoricalMemberIds,
        })
      : Promise.resolve({ data: [] as HistoricalMemberRef[] }),
    resolveSinglePrivateStorageUrl(
      "gym-assets",
      (gymDetails as { logo_url?: string | null } | null)?.logo_url
    ),
    resolvePrivateStorageUrls("member-avatars", rawAvatarPaths),
  ]);

  const historicalMemberRefMap = new Map<string, HistoricalMemberRef>();
  for (const ref of (historicalRefsRes.data || []) as HistoricalMemberRef[]) {
    historicalMemberRefMap.set(ref.member_id, ref);
  }

  const verifiedPaidByMembership = buildVerifiedPaidByMembership(allPayments);

  // Build authorized staff lookup for payment recording attribution
  const staffMap = new Map<string, { name: string; role: string }>();
  for (const su of staffUsersRes.data || []) {
    const prof = su.profiles as unknown as { id?: string; full_name?: string | null } | null;
    if (su.user_id && prof?.full_name) {
      staffMap.set(su.user_id, { name: prof.full_name, role: su.role });
    }
  }
  const ownerId = gym?.accounts?.owner_id;
  if (ownerId && !staffMap.has(ownerId)) {
    const callerFullName = authContext.profile?.full_name;
    if (ownerId === authContext.userId && callerFullName) {
      staffMap.set(ownerId, { name: callerFullName, role: "owner" });
    } else {
      const { data: ownerProf } = await supabase
        .from("profiles")
        .select("id, full_name")
        .eq("id", ownerId)
        .maybeSingle();
      if (ownerProf?.full_name) {
        staffMap.set(ownerId, { name: ownerProf.full_name, role: "owner" });
      }
    }
  }

  const formattedLedger: PaymentLedgerItem[] = allPayments.map((p) => {
    const member = p.members as unknown as {
      full_name?: string;
      phone?: string;
      email?: string | null;
      avatar_url?: string | null;
      imported_at?: string | null;
    } | null;
    const branch = p.branches as unknown as {
      name?: string;
      address?: string | null;
      city?: string | null;
    } | null;
    const membership = p.memberships as unknown as {
      id?: string;
      start_date?: string | null;
      end_date?: string | null;
      agreed_fee?: number | string | null;
      is_imported: boolean;
      opening_paid_amount?: number | string | null;
      opening_due_amount?: number | string | null;
      notes?: string | null;
      created_at?: string | null;
      membership_plans?: { name?: string; price?: number | string } | null;
    } | null;
    const utr = extractUtrFromNotes(p.notes);
    const proofUrl = extractProofUrlFromNotes(p.notes);
    const isMemberUpiSubmission = Boolean(p.notes && p.notes.startsWith("Member UPI"));
    const planName =
      membership?.membership_plans?.name ||
      (p.notes && !isMemberUpiSubmission ? p.notes : "Membership Fee");

    // Only attribute "Recorded by" for non-member-submitted payments when created_by matches a staff/owner user
    const recorder =
      !isMemberUpiSubmission && p.created_by ? staffMap.get(p.created_by) : undefined;

    const derivedFinancials =
      membership && p.membership_id
        ? computeMembershipFinancials({
            isMigrated: membership.is_imported,
            agreedFee: membership.agreed_fee,
            openingPaidAmount: membership.opening_paid_amount,
            openingDueAmount: membership.opening_due_amount,
            planPrice: membership.membership_plans?.price ?? null,
            verifiedPaymentsTotal: verifiedPaidByMembership.get(p.membership_id) || 0,
            memberImportedAt: member?.imported_at,
            membershipCreatedAt: membership.created_at,
            membershipNotes: membership.notes,
          })
        : null;

    const historicalRef = !member ? historicalMemberRefMap.get(p.member_id) : undefined;

    return {
      id: p.id,
      memberId: p.member_id,
      memberName: member?.full_name || historicalRef?.member_label || "Unknown Member",
      memberPhone: member?.phone || historicalRef?.reference_code || "",
      memberEmail: member?.email || null,
      memberAvatarUrl:
        (member?.avatar_url ? avatarSignedMap.get(member.avatar_url) : undefined) || null,
      branchName: branch?.name || "Main Branch",
      planName,
      membershipId: p.membership_id,
      membershipStartDate: membership?.start_date || null,
      membershipEndDate: membership?.end_date || null,
      outstandingDues:
        member && derivedFinancials && derivedFinancials.currentDue !== null
          ? derivedFinancials.currentDue
          : undefined,
      amount: Number(p.amount),
      paymentMethod: p.payment_method,
      paymentStatus: p.payment_status,
      paymentDate: p.payment_date,
      createdAt: p.created_at,
      notes: p.notes,
      utr,
      proofUrl,
      verifiedByName: staffMap.get(p.verified_by)?.name,
      verifiedByRole: staffMap.get(p.verified_by)?.role,
      verifiedAt: p.verified_at ?? undefined,
      recordedByName: recorder?.name || null,
      recordedByRole: recorder?.role || null,
      recordedAt: recorder ? p.created_at : null,
    };
  });

  const memberImportedAtMap = new Map<string, string | null>();
  for (const p of allPayments) {
    const pm = p.members as unknown as { id?: string; imported_at?: string | null } | null;
    if (pm?.id && !memberImportedAtMap.has(pm.id)) {
      memberImportedAtMap.set(pm.id, pm.imported_at ?? null);
    }
  }

  const contractsByMemberId = new Map<
    string,
    Array<{
      id: string;
      planName: string;
      startDate?: string | null;
      endDate?: string | null;
      status?: string | null;
      isImported?: boolean;
      currentDue: number | null;
      isBalanceKnown: boolean;
    }>
  >();

  const memberLookupById = new Map(members.map((m) => [m.id, m]));
  const branchNameById = new Map((branches || []).map((b) => [b.id, b.name]));
  const migratedBalances: MigratedBalanceRow[] = [];

  if (canViewLedger && !hasLedgerError) {
    for (const ms of membershipsRes.data || []) {
      const plan = ms.membership_plans as unknown as {
        name?: string;
        price?: number | string | null;
      } | null;
      const financials = computeMembershipFinancials({
        isMigrated: ms.is_imported,
        agreedFee: ms.agreed_fee,
        openingPaidAmount: ms.opening_paid_amount,
        openingDueAmount: ms.opening_due_amount,
        planPrice: plan?.price ?? null,
        verifiedPaymentsTotal: verifiedPaidByMembership.get(ms.id) || 0,
        memberImportedAt: memberImportedAtMap.get(ms.member_id) ?? null,
        membershipCreatedAt: ms.created_at,
        membershipNotes: ms.notes,
      });
      const existing = contractsByMemberId.get(ms.member_id) || [];
      existing.push({
        id: ms.id,
        planName: plan?.name || "Membership",
        startDate: ms.start_date,
        endDate: ms.end_date,
        status: ms.status,
        isImported: Boolean(ms.is_imported),
        currentDue: financials.currentDue,
        isBalanceKnown: financials.isBalanceKnown,
      });
      contractsByMemberId.set(ms.member_id, existing);

      if (isAuthoritativeImportedContract({ isImported: ms.is_imported })) {
        const memberObj = memberLookupById.get(ms.member_id);
        if (memberObj) {
          migratedBalances.push({
            membershipId: ms.id,
            memberId: ms.member_id,
            memberName: memberObj.full_name,
            memberPhone: memberObj.phone,
            branchId: ms.branch_id || memberObj.branch_id,
            branchName: branchNameById.get(ms.branch_id || memberObj.branch_id) || "",
            planName: plan?.name || "Membership",
            startDate: ms.start_date,
            endDate: ms.end_date,
            status: ms.status,
            agreedFee: financials.effectiveAgreedFee,
            openingPaidAmount: financials.openingPaidAmount,
            openingDueAmount: financials.openingDueAmount,
            verifiedPaidPostImport: verifiedPaidByMembership.get(ms.id) || 0,
            currentDue: financials.currentDue,
            isBalanceKnown: financials.isBalanceKnown,
          });
        }
      }
    }
  }

  const staffContractsReady = Boolean(
    !canViewLedger &&
      !membersRes.error &&
      !staffContractsRes.error &&
      Array.isArray(staffContractsRes.data)
  );

  if (staffContractsReady) {
    interface StaffContractProjectionRow {
      membership_id: string;
      member_id: string;
      plan_name: string;
      start_date?: string | null;
      end_date?: string | null;
      status?: string | null;
      is_imported?: boolean | null;
      current_due: number | string | null;
      is_balance_known: boolean;
    }
    for (const row of staffContractsRes.data as StaffContractProjectionRow[]) {
      const existing = contractsByMemberId.get(row.member_id) || [];
      existing.push({
        id: row.membership_id,
        planName: row.plan_name || "Membership",
        startDate: row.start_date ?? null,
        endDate: row.end_date ?? null,
        status: row.status ?? null,
        isImported: Boolean(row.is_imported),
        currentDue:
          row.is_balance_known && row.current_due !== null && row.current_due !== undefined
            ? Number(row.current_due)
            : null,
        isBalanceKnown: Boolean(row.is_balance_known),
      });
      contractsByMemberId.set(row.member_id, existing);
    }
  }

  const hasContractsData = (canViewLedger && !hasLedgerError) || staffContractsReady;

  const modalMembers = members.map((m) => ({
    id: m.id,
    fullName: m.full_name,
    phone: m.phone,
    branchId: m.branch_id,
    avatarUrl: (m.avatar_url ? avatarSignedMap.get(m.avatar_url) : undefined) || null,
    contracts: hasContractsData
      ? contractsByMemberId.get(m.id) || []
      : undefined,
  }));

  const modalBranches = (branches || []).map((b) => ({
    id: b.id,
    name: b.name,
  }));

  const contractsReadState: "ready" | "error" | "restricted" = canViewLedger
    ? hasLedgerError
      ? "error"
      : "ready"
    : staffContractsReady
      ? "ready"
      : "restricted";

  const openingMetrics = computeOpeningBalancesRecoveryMetrics(migratedBalances);
  const openingBalancesLifecycle: OpeningBalancesLifecycleState = !canViewLedger
    ? "hidden"
    : deriveOpeningBalancesLifecycleState({
        hasAuthorizedImportedContracts:
          !authorizedImportedCountRes.error &&
          Number(authorizedImportedCountRes.count ?? 0) > 0,
        branchImportedCount: migratedBalances.length,
        isComplete:
          !hasLedgerError &&
          !authorizedImportedCountRes.error &&
          typeof authorizedImportedCountRes.count === "number",
        remainingDueTotal: openingMetrics.remainingDueTotal,
        unconfirmedCount: openingMetrics.unconfirmedCount,
        isBranchScoped: Boolean(branchContext.selectedBranchId),
      });

  const todayStr = getTodayIST();

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {!canViewLedger && (
        <div
          role="status"
          className="rounded-[14px] border border-warning-border bg-warning-bg px-4 py-3 text-xs font-medium text-warning-foreground"
        >
          Gym-wide payment ledger history and approval queues require Manager, Partner, or Owner permissions. You can still record walk-in payments here or from an individual member&apos;s profile.
        </div>
      )}
      {canViewLedger && hasLedgerError && (
        <div
          role="alert"
          className="rounded-[14px] border border-destructive-border bg-destructive-bg px-4 py-3 text-xs font-semibold text-destructive-foreground"
        >
          Unable to load complete payment ledger data. Refresh to retry.
        </div>
      )}
      <PaymentsLedgerClient
        gymId={gymId}
        gymName={gymDetails?.name || gym?.name || "Our Gym"}
        gymPhone={gymDetails?.phone || gym?.phone || null}
        gymEmail={gymDetails?.email || null}
        gymAddress={gymDetails?.address || null}
        gymLogoUrl={gymLogoUrl}
        todayStr={todayStr}
        payments={canViewLedger && !hasLedgerError ? formattedLedger : null}
        migratedBalances={canViewLedger && !hasLedgerError ? migratedBalances : []}
        initialView={
          resolvedSearchParams.view === "migrated" ||
          resolvedSearchParams.view === "opening"
            ? "migrated"
            : "live"
        }
        members={modalMembers}
        branches={modalBranches}
        canManageMembers={canManageMembers}
        contractsReadState={contractsReadState}
        openingBalancesLifecycle={openingBalancesLifecycle}
        isBranchScoped={Boolean(branchContext.selectedBranchId)}
      />
    </div>
  );
}
