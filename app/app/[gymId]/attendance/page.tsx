import { createClient } from "@/lib/supabase/server";
import { getAuthorizedActionContext } from "@/lib/auth/guard";
import { cookies } from "next/headers";
import { resolveBranchContext } from "@/lib/auth/branch-context";
import { isMembershipValidForAttendance } from "@/lib/utils";
import {
  StaffCheckInClient,
  AttendanceMember,
  LiveCheckInItem,
} from "@/components/attendance/staff-checkin-client";
import { resolvePrivateStorageUrls } from "@/lib/storage/private-urls";

interface AttendancePageProps {
  params: Promise<{ gymId: string }>;
  searchParams?: Promise<{ branchId?: string; date?: string; view?: string }>;
}

export default async function AttendancePage({ params, searchParams }: AttendancePageProps) {
  const [{ gymId }, resolvedSearchParams, cookieStore, authContext] = await Promise.all([
    params,
    searchParams ? searchParams : Promise.resolve({} as { branchId?: string; date?: string; view?: string }),
    cookies(),
    params.then(({ gymId: id }) => getAuthorizedActionContext({ gymId: id, capability: "attendance:record" })),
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

  const gymTimezone = "Asia/Kolkata";
  const todayStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: gymTimezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

  const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
  const requestedDate =
    resolvedSearchParams.date && dateRegex.test(resolvedSearchParams.date)
      ? resolvedSearchParams.date
      : todayStr;
  const selectedDateStr = requestedDate > todayStr ? todayStr : requestedDate;
  const targetDates = Array.from(new Set([todayStr, selectedDateStr]));

  const isTrainer = authContext.role === "trainer";

  // 1. Members & memberships: trainers use restricted non-financial projection RPCs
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
            }>
          ).map((m) => ({
            id: m.id,
            full_name: m.full_name,
            phone: "",
            branch_id: m.branch_id,
            status: m.status,
            avatar_url: m.avatar_url,
            branches: m.branch_name ? { name: m.branch_name } : null,
          })),
          error: res.error,
        }))
    : (() => {
        let membersQuery = supabase
          .from("members")
          .select("id, full_name, phone, branch_id, status, avatar_url, branches(name)")
          .order("full_name");

        if (branchContext.selectedBranchId) {
          membersQuery = membersQuery.eq("branch_id", branchContext.selectedBranchId);
        } else if (branchContext.effectiveBranchIds.length > 0) {
          membersQuery = membersQuery.in("branch_id", branchContext.effectiveBranchIds);
        }
        return membersQuery;
      })();

  // 2. Attendance query for today (Quick Check-In) and selected history date
  let attendanceQuery = supabase
    .from("attendance")
    .select(
      "id, branch_id, member_id, check_in_date, check_in_time, check_in_method, verified_by, is_override, override_reason, branches(name)"
    )
    .in("check_in_date", targetDates)
    .order("check_in_time", { ascending: false });

  if (branchContext.selectedBranchId) {
    attendanceQuery = attendanceQuery.eq("branch_id", branchContext.selectedBranchId);
  } else if (branchContext.effectiveBranchIds.length > 0) {
    attendanceQuery = attendanceQuery.in("branch_id", branchContext.effectiveBranchIds);
  }

  // 3. Memberships query for active validation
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
          ).map((ms) => ({
            member_id: ms.member_id,
            status: ms.status,
            start_date: ms.start_date,
            end_date: ms.end_date,
            membership_plans: ms.plan_name ? { name: ms.plan_name } : null,
          })),
          error: res.error,
        }))
    : (() => {
        let membershipsQuery = supabase
          .from("memberships")
          .select("member_id, status, start_date, end_date, membership_plans(name)")
          .eq("gym_id", gymId)
          .in("status", ["active", "expired", "frozen", "cancelled"])
          .order("end_date", { ascending: false });

        if (branchContext.selectedBranchId) {
          membershipsQuery = membershipsQuery.eq("branch_id", branchContext.selectedBranchId);
        } else if (branchContext.effectiveBranchIds.length > 0) {
          membershipsQuery = membershipsQuery.in("branch_id", branchContext.effectiveBranchIds);
        }
        return membershipsQuery;
      })();

  // 4. Profiles query for staff names
  const profilesQuery = supabase
    .from("profiles")
    .select("id, full_name");

  // Execute queries concurrently
  const [membersRes, attendanceRes, membershipsRes, profilesRes] = await Promise.all([
    membersPromise,
    attendanceQuery,
    membershipsPromise,
    profilesQuery,
  ]);

  const branchList =
    authContext.branchIds.length > 0
      ? authContext.branches.filter((b) => authContext.branchIds.includes(b.id))
      : authContext.branches;
  const primaryBranch =
    branchList.find((b) => b.id === branchContext.selectedBranchId) || branchList[0];
  const branchId = primaryBranch?.id || "";

  const hasAttendanceReadError = Boolean(
    membersRes.error || attendanceRes.error || membershipsRes.error
  );
  const members = membersRes.data || [];
  const attendanceRows = attendanceRes.data || [];
  const memberships = membershipsRes.data || [];
  const profiles = profilesRes.data || [];

  // Staff profile map
  const staffMap = new Map<string, string>();
  profiles.forEach((p) => {
    staffMap.set(p.id, p.full_name);
  });

  // Best membership per member: active current contract first, then earliest upcoming, then expired
  const membershipMap = new Map<
    string,
    { status: string; start_date?: string | null; end_date: string; membership_plans?: { name?: string } | null }
  >();
  function getAttendanceContractRank(m: { status: string; start_date?: string | null; end_date: string }): number {
    if (m.status === "active" && (!m.start_date || m.start_date <= todayStr) && m.end_date >= todayStr) {
      return 1;
    }
    if (m.status === "active" && m.start_date && m.start_date > todayStr) {
      return 2;
    }
    if (["active", "expired"].includes(m.status) && m.end_date < todayStr) return 3;
    return 4;
  }
  const typedMemberships = (memberships || []) as unknown as Array<{
    member_id: string;
    status: string;
    start_date?: string | null;
    end_date: string;
    membership_plans?: { name?: string } | null;
  }>;
  typedMemberships.forEach((m) => {
    const existing = membershipMap.get(m.member_id);
    if (!existing) {
      membershipMap.set(m.member_id, m);
      return;
    }
    if (getAttendanceContractRank(m) < getAttendanceContractRank(existing)) {
      membershipMap.set(m.member_id, m);
    }
  });

  // Member basic lookup map
  const memberMap = new Map<string, { fullName: string; phone: string; branchName?: string }>();
  members.forEach((m) => {
    const branchInfo = m.branches as unknown as { name?: string } | null;
    memberMap.set(m.id, {
      fullName: m.full_name,
      phone: m.phone,
      branchName: branchInfo?.name || "Main Branch",
    });
  });

  // Today's check-ins map for Quick Check-In register
  const todayCheckedInMap = new Map<string, { time: string; attendanceId: string }>();
  attendanceRows.forEach((a) => {
    if (a.check_in_date === todayStr) {
      todayCheckedInMap.set(a.member_id, { time: a.check_in_time, attendanceId: a.id });
    }
  });

  // History rows strictly for selectedDateStr
  const selectedAttendanceList = attendanceRows.filter(
    (a) => a.check_in_date === selectedDateStr
  );

  // Construct History records list
  const liveCheckIns: LiveCheckInItem[] = selectedAttendanceList.map((a) => {
    const memData = memberMap.get(a.member_id);
    const membership = membershipMap.get(a.member_id);
    const validation = isMembershipValidForAttendance(membership, selectedDateStr);
    const persistedOverride = (a as { is_override?: boolean | null }).is_override;
    const isOverride =
      typeof persistedOverride === "boolean" ? persistedOverride : !validation.isValid;
    const overrideReason =
      (a as { override_reason?: string | null }).override_reason ?? null;
    const staffName = a.verified_by ? staffMap.get(a.verified_by) || "Staff" : "Reception Desk";
    const branchInfo = a.branches as unknown as { name?: string } | null;

    return {
      id: a.id,
      memberId: a.member_id,
      memberName: memData?.fullName || "Gym Member",
      memberPhone: memData?.phone || "",
      branchId: a.branch_id,
      checkInTime: a.check_in_time,
      checkInMethod: (a.check_in_method || "staff_manual") as
        | "staff_manual"
        | "member_portal"
        | "kiosk_qr"
        | "biometric",
      isOverride,
      overrideReason,
      verifiedBy: a.verified_by,
      verifiedByName: a.check_in_method === "member_portal" ? "Member Self Check-In" : staffName,
      branchName: branchInfo?.name || memData?.branchName || "Main Branch",
    };
  });

  const avatarSignedMap = await resolvePrivateStorageUrls(
    "member-avatars",
    members.map((m) => m.avatar_url)
  );

  // Construct Quick Check-In Members (always evaluated against todayStr)
  const formattedMembers: AttendanceMember[] = members.map((m) => {
    const mem = membershipMap.get(m.id);
    let daysLeft: number | undefined;

    if (mem && mem.end_date) {
      const targetDate = new Date(todayStr + "T00:00:00+05:30");
      const expDate = new Date(mem.end_date + "T00:00:00+05:30");
      const diffTime = expDate.getTime() - targetDate.getTime();
      daysLeft = Math.round(diffTime / (1000 * 60 * 60 * 24));
    }

    const validation = isMembershipValidForAttendance(mem, todayStr);
    const branchInfo = m.branches as unknown as { name?: string } | null;
    const checkedInInfo = todayCheckedInMap.get(m.id);

    return {
      id: m.id,
      fullName: m.full_name,
      phone: m.phone,
      branchId: m.branch_id,
      branchName: branchInfo?.name || "Main Branch",
      status: m.status,
      hasActiveMembership: m.status === "active" && validation.isValid,
      planName: mem?.membership_plans?.name,
      planStartDate: mem?.start_date ?? undefined,
      planEndDate: mem?.end_date,
      daysLeft,
      isExpired: !!mem && getAttendanceContractRank(mem) === 3,
      isUpcoming: validation.isUpcoming,
      checkedInToday: !!checkedInInfo,
      checkInTime: checkedInInfo?.time,
      attendanceId: checkedInInfo?.attendanceId,
      avatarUrl: (m.avatar_url ? avatarSignedMap.get(m.avatar_url) : undefined) ?? null,
    };
  });

  const canOverride = ["owner", "partner", "manager"].includes(authContext.role);
  const rawMetaName = authContext.user.user_metadata?.full_name;
  const metadataName =
    typeof rawMetaName === "string" && rawMetaName.trim().length > 0
      ? rawMetaName.trim()
      : null;
  const profileName =
    typeof authContext.profile?.full_name === "string" && authContext.profile.full_name.trim().length > 0
      ? authContext.profile.full_name.trim()
      : null;
  const currentUserName: string = metadataName || profileName || "Staff";

  return (
    <div className="space-y-6 max-w-7xl mx-auto text-foreground">
      {hasAttendanceReadError && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
        >
          Unable to load complete attendance or membership eligibility records right now. Try refreshing before relying on member status badges.
        </div>
      )}
      <StaffCheckInClient
        gymId={gymId}
        branchId={branchId}
        branches={branchList.map((b) => ({ id: b.id, name: b.name }))}
        initialMembers={formattedMembers}
        initialLiveCheckIns={liveCheckIns}
        canOverride={canOverride}
        currentUserName={currentUserName}
        selectedDate={selectedDateStr}
        todayDate={todayStr}
        initialView={resolvedSearchParams.view === "history" ? "history" : "checkin"}
      />
    </div>
  );
}
