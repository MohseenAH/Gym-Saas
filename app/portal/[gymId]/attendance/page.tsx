import { createClient, getCachedUser } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { CalendarCheck, Flame, Clock, CheckCircle } from "lucide-react";
import { MemberCheckInButton } from "@/components/portal/member-checkin-button";
import { getTodayIST } from "@/lib/utils";

interface AttendancePageProps {
  params: Promise<{ gymId: string }>;
}

export default async function MemberAttendancePage({ params }: AttendancePageProps) {
  const { gymId } = await params;
  const user = await getCachedUser();
  const supabase = await createClient();

  const { data: member } = await supabase
    .from("members")
    .select("id, full_name, branches!inner(gym_id)")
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

  const today = getTodayIST();

  // Fetch today's check-in
  const { data: todayCheckIn } = await supabase
    .from("attendance")
    .select("id, check_in_time")
    .eq("member_id", member.id)
    .eq("check_in_date", today)
    .maybeSingle();

  // Fetch past attendance history
  const { data: history } = await supabase
    .from("attendance")
    .select("id, check_in_date, check_in_time, check_in_method")
    .eq("member_id", member.id)
    .order("check_in_date", { ascending: false });

  const allAttendance = history || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-black text-foreground tracking-tight">Workout Attendance</h1>
        <p className="text-xs text-muted-foreground mt-1">
          Track your daily workout consistency and gym check-ins
        </p>
      </div>

      {/* 1-Tap Check In Widget */}
      <MemberCheckInButton
        gymId={gymId}
        memberId={member.id}
        initialCheckedIn={!!todayCheckIn}
        checkInTime={todayCheckIn?.check_in_time}
      />

      {/* Streak / Consistency Stats */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
        <div className="bg-card p-3 sm:p-5 rounded-2xl sm:rounded-3xl border border-border shadow-xs flex items-center gap-3 sm:gap-4 text-card-foreground">
          <div className="h-7 w-7 sm:h-9 sm:w-9 flex items-center justify-center shrink-0 bg-amber-500/10 text-amber-600 rounded-xl sm:rounded-2xl shadow-2xs">
            <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-lg sm:text-2xl font-bold tracking-tight text-foreground truncate">{allAttendance.length}</div>
            <div className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">Total Workouts</div>
          </div>
        </div>

        <div className="bg-card p-3 sm:p-5 rounded-2xl sm:rounded-3xl border border-border shadow-xs flex items-center gap-3 sm:gap-4 text-card-foreground">
          <div className="h-7 w-7 sm:h-9 sm:w-9 flex items-center justify-center shrink-0 bg-primary/10 text-primary rounded-xl sm:rounded-2xl shadow-2xs">
            <CalendarCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-base font-bold text-foreground truncate">
              {todayCheckIn ? "Checked In Today" : "Not Checked In Yet"}
            </div>
            <div className="text-[10px] sm:text-xs font-semibold uppercase tracking-wider text-muted-foreground truncate">Today&apos;s Status</div>
          </div>
        </div>
      </div>

      {/* Attendance History Feed */}
      <div className="bg-card rounded-3xl border border-border shadow-xs overflow-hidden">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <div className="text-sm font-bold text-card-foreground">Past Check-Ins</div>
          <div className="text-xs text-muted-foreground font-medium">{allAttendance.length} sessions</div>
        </div>

        <div className="divide-y divide-border">
          {allAttendance.length === 0 ? (
            <div className="p-10 text-center text-xs text-muted-foreground font-medium">
              No check-ins recorded yet. Tap &quot;1-Tap Check In Now&quot; above when you arrive!
            </div>
          ) : (
            allAttendance.map((a) => (
              <div key={a.id} className="p-4 flex items-center justify-between hover:bg-muted/30 transition-colors">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-primary/10 text-primary rounded-xl flex items-center justify-center">
                    <CheckCircle className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-foreground">
                      {new Date(a.check_in_date).toLocaleDateString("en-US", {
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      })}
                    </div>
                    <div className="text-[11px] text-muted-foreground capitalize">
                      Method: {a.check_in_method.replace("_", " ")}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                  <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                  <span>
                    {new Date(a.check_in_time).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}