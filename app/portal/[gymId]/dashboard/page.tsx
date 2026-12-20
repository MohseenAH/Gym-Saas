import { createClient, getCachedUser } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { UserCheck, Dumbbell, Calendar, CreditCard, Bell, ArrowRight } from "lucide-react";
import Link from "next/link";
import { MemberCheckInButton } from "@/components/portal/member-checkin-button";
import { PayDuesModal } from "@/components/portal/pay-dues-modal";
import { getTodayIST } from "@/lib/utils";
import { isNoticeExpired } from "@/lib/validations/notices";
import {
  classifyMembershipLifecycle,
  computeMembershipFinancials,
  roundMoney,
} from "@/lib/utils/membership-dues";

interface BranchRelation {
  name: string;
  gyms: { name: string } | null;
}

interface PlanRelation {
  name: string;
  price: number;
  duration_days: number;
}

interface PageProps {
  params: Promise<{ gymId: string }>;
}

export default async function MemberPortalDashboardPage({ params }: PageProps) {
  const { gymId } = await params;
  const user = await getCachedUser();
  const supabase = await createClient();

  const { data: member } = await supabase
    .from("members")
    .select("id, full_name, phone, email, status, branch_id, imported_at, branches!inner(gym_id, name, gyms(name))")
    .eq("user_id", user?.id)
    .eq("branches.gym_id", gymId)
    .eq("status", "active")
    .maybeSingle();

  if (!member) {
    const workspacesRes =
      typeof supabase.rpc === "function"
        ? await supabase.rpc("get_member_receipt_workspaces_v1")
        : { data: [], error: null };
    const isInactive = ((workspacesRes.data || []) as Array<{ gym_id: string; member_status: string }>).some(
      (w) => w.gym_id === gymId && w.member_status === "inactive"
    );
    redirect(isInactive ? `/portal/${gymId}/payments` : "/select-workspace");
  }

  const branchData = member.branches as unknown as BranchRelation | null;
  const gymName = branchData?.gyms?.name || "Gym";
  const branchName = branchData?.name || "Main Branch";

  // Fetch today's check-in status, active membership, and active notices in parallel
  const today = getTodayIST();
  const now = new Date();
  const nowIso = now.toISOString();
  const nowMs = now.getTime();
  const [todayCheckInRes, membershipsRes, verifiedPaymentsRes, noticesRes] = await Promise.all([
    supabase
      .from("attendance")
      .select("id, check_in_time")
      .eq("member_id", member.id)
      .eq("check_in_date", today)
      .maybeSingle(),
    supabase
      .from("memberships")
      .select(
        "id, start_date, end_date, status, agreed_fee, is_imported, opening_paid_amount, opening_due_amount, notes, created_at, membership_plans(name, price, duration_days)"
      )
      .eq("member_id", member.id)
      .in("status", ["active", "expired"])
      .order("end_date", { ascending: false }),
    supabase
      .from("payments")
      .select("membership_id, amount, payment_status")
      .eq("member_id", member.id)
      .in("payment_status", ["paid", "partial"]),
    supabase
      .from("notices")
      .select("id, title, content, priority, published_at, expires_at, branch_id")
      .eq("gym_id", gymId)
      .eq("is_active", true)
      .lte("published_at", nowIso)
      .or(
        `and(or(expires_at.is.null,expires_at.gt.${nowIso}),or(branch_id.is.null,branch_id.eq.${member.branch_id}))`
      )
      .order("published_at", { ascending: false })
      .limit(3),
  ]);

  const todayCheckIn = todayCheckInRes.data;
  const candidateMemberships = membershipsRes.data || [];
  const membership =
    candidateMemberships.find(
      (m) => m.status === "active" && (!m.start_date || m.start_date <= today) && m.end_date >= today
    ) ||
    candidateMemberships.find((m) => m.status === "active" && m.start_date > today) ||
    candidateMemberships[0] ||
    null;
  const notices = (noticesRes.data || []).filter(
    (n) =>
      (!n.branch_id || n.branch_id === member.branch_id) &&
      !isNoticeExpired(n.expires_at, nowMs)
  );

  const lifecycle = membership
    ? classifyMembershipLifecycle({
        status: membership.status,
        startDate: membership.start_date,
        endDate: membership.end_date,
        todayIST: today,
      })
    : null;
  const daysRemaining = lifecycle ? Math.max(0, lifecycle.daysLeft) : 0;

  const planData = membership?.membership_plans as unknown as PlanRelation | null;
  const planName = planData?.name || "No Active Plan";

  const hasBillingReadError = Boolean(
    membershipsRes.error || verifiedPaymentsRes.error
  );
  let knownPositiveDuesSum = 0;
  let hasKnownContract = false;
  let hasUnknownContract = false;
  if (!hasBillingReadError) {
    for (const contract of candidateMemberships) {
      const cPlan = contract.membership_plans as unknown as PlanRelation | null;
      const paidForContract = (verifiedPaymentsRes.data || [])
        .filter((p) => p.membership_id === contract.id)
        .reduce((sum, p) => sum + Number(p.amount || 0), 0);
      const financials = computeMembershipFinancials({
        isMigrated: contract.is_imported,
        agreedFee: (contract as { agreed_fee?: number | string | null }).agreed_fee,
        openingPaidAmount: (contract as { opening_paid_amount?: number | string | null }).opening_paid_amount,
        openingDueAmount: (contract as { opening_due_amount?: number | string | null }).opening_due_amount,
        planPrice: cPlan?.price ?? null,
        verifiedPaymentsTotal: paidForContract,
        memberImportedAt: (member as { imported_at?: string | null }).imported_at,
        membershipCreatedAt: (contract as { created_at?: string | null }).created_at,
        membershipNotes: (contract as { notes?: string | null }).notes,
      });
      if (financials.isBalanceKnown && financials.currentDue !== null) {
        hasKnownContract = true;
        knownPositiveDuesSum += financials.currentDue;
      } else {
        hasUnknownContract = true;
      }
    }
  }
  const isPortalBalanceKnown =
    !hasBillingReadError &&
    ((hasKnownContract && knownPositiveDuesSum > 0) || !hasUnknownContract);
  const payDueDefaultAmount =
    !hasBillingReadError && hasKnownContract && knownPositiveDuesSum > 0
      ? roundMoney(knownPositiveDuesSum)
      : null;

  return (
    <div className="space-y-6">
      {hasBillingReadError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
        >
          Unable to load your complete membership or payment history right now. Please refresh or check with the gym front desk.
        </div>
      )}
      {/* Member Hero Card */}
      <div className="bg-card rounded-3xl border border-border shadow-xs p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all">
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-2xl bg-primary/10 text-primary flex items-center justify-center font-black text-xl border border-primary/20 shrink-0">
            {member.full_name ? member.full_name[0].toUpperCase() : "M"}
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground tracking-tight">
              {member.full_name}
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              {branchName} &bull; {member.phone}
            </p>
          </div>
        </div>

        <div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
            <UserCheck className="w-3.5 h-3.5" /> Active Member
          </span>
        </div>
      </div>

      {/* 1-Tap Attendance Check-In Widget */}
      <MemberCheckInButton
        gymId={gymId}
        memberId={member.id}
        initialCheckedIn={!!todayCheckIn}
        checkInTime={todayCheckIn?.check_in_time}
      />

      {/* Digital Membership Pass Card */}
      <div className="bg-gradient-to-br from-card via-card to-primary/10 border border-border text-foreground rounded-3xl p-6 shadow-md relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-4 -translate-y-4 w-44 h-44 bg-primary/15 rounded-full blur-3xl pointer-events-none" />
        
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-primary/10 text-primary rounded-xl">
              <Dumbbell className="w-4 h-4" />
            </div>
            <span className="text-xs font-black tracking-wider uppercase text-muted-foreground">
              {gymName} Pass
            </span>
          </div>
          <span
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wider uppercase ${
              membership
                ? "bg-emerald-500/15 text-emerald-500 border border-emerald-500/30"
                : "bg-muted text-muted-foreground border border-border"
            }`}
          >
            {lifecycle?.isUpcoming
              ? "Upcoming Plan"
              : lifecycle?.isActiveNow
                ? "Active Contract"
                : "Expired"}
          </span>
        </div>

        <div className="mt-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs text-muted-foreground uppercase font-bold tracking-wider">Plan Name</div>
            <div className="text-2xl font-black tracking-tight text-foreground mt-0.5">
              {planName}
            </div>
            {membership && (
              <div className="text-xs text-muted-foreground mt-1 flex items-center gap-2">
                {lifecycle?.isUpcoming ? (
                  <>
                    <span>Starts on: {membership.start_date}</span>
                    <span>•</span>
                    <span className="text-primary font-bold">Valid until {membership.end_date}</span>
                  </>
                ) : lifecycle?.isExpired ? (
                  <span>Expired on: {membership.end_date}</span>
                ) : (
                  <>
                    <span>Valid until: {membership.end_date}</span>
                    <span>•</span>
                    <span className="text-primary font-bold">{daysRemaining} days left</span>
                  </>
                )}
              </div>
            )}
          </div>

          <div>
            <PayDuesModal
              gymId={gymId}
              branchId={member.branch_id}
              memberId={member.id}
              membershipId={membership?.id || null}
              gymName={gymName}
              planName={planName}
              amount={payDueDefaultAmount}
              isBalanceKnown={isPortalBalanceKnown}
            />
          </div>
        </div>
      </div>

      {/* Gym Notice Board Announcements */}
      <div className="bg-card rounded-3xl border border-border shadow-xs p-6">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-amber-500/10 text-amber-500 rounded-xl">
              <Bell className="w-4 h-4" />
            </div>
            <h2 className="text-sm font-bold text-foreground">Gym Notice Board</h2>
          </div>
          <Link
            href={`/portal/${gymId}/notices`}
            className="text-xs font-bold text-primary hover:opacity-80 flex items-center gap-1 transition-opacity"
          >
            View All <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {!notices || notices.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground font-medium">
            No notices posted right now. Have a great workout!
          </div>
        ) : (
          <div className="space-y-3">
            {notices.map((n) => (
              <div
                key={n.id}
                className={`p-4 rounded-2xl border text-xs ${
                  n.priority === "urgent"
                    ? "bg-rose-500/5 dark:bg-rose-500/10 border-rose-500/20 text-rose-500"
                    : n.priority === "important"
                    ? "bg-amber-500/5 dark:bg-amber-500/10 border-amber-500/20 text-amber-500"
                    : "bg-muted/30 border-border text-foreground"
                }`}
              >
                <div className="flex items-center justify-between font-bold mb-1">
                  <span>{n.title}</span>
                  <span className="text-[10px] font-semibold text-muted-foreground">
                    {new Date(n.published_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">{n.content}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Quick Links Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        <Link
          href={`/portal/${gymId}/attendance`}
          className="p-3 sm:p-5 bg-card rounded-2xl sm:rounded-3xl border border-border shadow-xs hover:border-primary/40 hover:bg-muted/20 transition-all flex items-center gap-2.5 sm:gap-3"
        >
          <div className="h-7 w-7 sm:h-9 sm:w-9 flex items-center justify-center shrink-0 bg-primary/10 text-primary rounded-xl sm:rounded-2xl shadow-2xs">
            <Calendar className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-foreground truncate">Attendance Log</div>
            <div className="text-[10px] sm:text-[11px] text-muted-foreground truncate">Workout streaks</div>
          </div>
        </Link>

        <Link
          href={`/portal/${gymId}/payments`}
          className="p-3 sm:p-5 bg-card rounded-2xl sm:rounded-3xl border border-border shadow-xs hover:border-primary/40 hover:bg-muted/20 transition-all flex items-center gap-2.5 sm:gap-3"
        >
          <div className="h-7 w-7 sm:h-9 sm:w-9 flex items-center justify-center shrink-0 bg-primary/10 text-primary rounded-xl sm:rounded-2xl shadow-2xs">
            <CreditCard className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-foreground truncate">Receipts</div>
            <div className="text-[10px] sm:text-[11px] text-muted-foreground truncate">Invoices & dues</div>
          </div>
        </Link>
      </div>
    </div>
  );
}