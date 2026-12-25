import { createClient, getCachedUser } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  AlertTriangle,
  ArrowRight,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldCheck,
  User,
} from "lucide-react";
import { logoutAction } from "@/lib/actions/auth";
import { loadWorkspaceAccess } from "@/lib/auth/redirect";
import { AuthSplitLayout } from "@/components/auth/auth-split-layout";
import {
  AuthBanner,
  AuthIconBadge,
} from "@/components/auth/auth-primitives";

const THUMBNAIL_IMAGES = [
  "/images/gym-thumb-1.jpg",
  "/images/gym-thumb-2.jpg",
  "/images/gym-thumb-3.jpg",
];

export default async function SelectWorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ notice?: string }>;
}) {
  const user = await getCachedUser();

  if (!user) {
    redirect("/login");
  }

  const supabase = await createClient();

  const { notice } = await searchParams;
  const access =
    notice === "unavailable" || notice === "denied"
      ? null
      : await loadWorkspaceAccess(supabase, user.id).catch(() => null);

  if (!access || access.destination.type === "suspended") {
    const denied =
      notice === "denied" || access?.destination.type === "suspended";

    return (
      <AuthSplitLayout
        imageSrc="/images/auth-gym-interior.jpg"
        anchorText="Access needs attention."
        anchorSubtext="We could not open a gym workspace for this account right now."
        title={denied ? "Access unavailable" : "Unable to verify access"}
        subtitle={
          user.email ? `Signed in as ${user.email}` : "Check your workspace access"
        }
      >
        <AuthIconBadge tone={denied ? "danger" : "warning"}>
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </AuthIconBadge>

        <AuthBanner tone={denied ? "danger" : "warning"}>
          {denied
            ? "Gym access is unavailable. Contact your gym owner or support."
            : "We couldn’t verify your gym access. Please try again."}
        </AuthBanner>

        <div className="space-y-2.5">
          <a
            href="/select-workspace"
            className="h-[44px] w-full rounded-[10px] bg-primary hover:bg-primary-hover text-primary-foreground text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Check access again</span>
          </a>

          <form action={logoutAction}>
            <button
              type="submit"
              className="h-[42px] w-full rounded-[10px] border border-border-strong bg-card hover:bg-hover text-foreground text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </form>
        </div>
      </AuthSplitLayout>
    );
  }

  const {
    destination,
    staffRoles,
    validMemberPortals,
    inactiveReceiptPortals,
  } = access;
  if (destination.type !== "selector") redirect(destination.path);

  let thumbCounter = 0;

  return (
    <AuthSplitLayout
      imageSrc="/images/auth-gym-interior.jpg"
      anchorText="Run every branch. Zero friction."
      anchorSubtext="Switch cleanly between your gym dashboards and member portals."
      title="Choose your workspace"
      subtitle={
        user.email
          ? `Select where you want to continue. Signed in as ${user.email}`
          : "Select where you want to continue."
      }
      cardWidth="wide"
    >
      <div className="space-y-2.5">
        {/* Staff & Admin Workspaces */}
        {staffRoles.map((item) => {
          const thumb =
            THUMBNAIL_IMAGES[thumbCounter++ % THUMBNAIL_IMAGES.length];
          const isOwner = item.role.toLowerCase() === "owner";
          const roleLabel = isOwner
            ? "Owner"
            : `${item.role.charAt(0).toUpperCase() + item.role.slice(1)}`;

          return (
            <Link
              key={item.gym_id}
              href={`/app/${item.gym_id}/dashboard`}
              className="group flex items-center justify-between gap-2.5 p-3 rounded-xl border border-border bg-card hover:border-border-strong hover:bg-hover/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative w-11 h-11 rounded-[10px] overflow-hidden shrink-0 border border-border bg-muted">
                  <Image
                    src={thumb}
                    alt={item.gyms?.name || "Gym workspace"}
                    fill
                    sizes="44px"
                    className="object-cover group-hover:scale-105 transition-transform duration-200 motion-reduce:transition-none"
                  />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-info-foreground block leading-tight">
                    Gym Dashboard
                  </span>
                  <h2 className="font-semibold text-foreground text-sm truncate mt-0.5">
                    {item.gyms?.name || "Gym Workspace"}
                  </h2>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground truncate max-w-[180px]">
                      <MapPin
                        className="w-3 h-3 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {item.gyms?.address || "Main Branch"}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-info-bg text-info-foreground border border-info-border shrink-0">
                      {isOwner ? (
                        <ShieldCheck
                          className="w-3 h-3 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <User
                          className="w-3 h-3 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span>{roleLabel}</span>
                    </span>
                  </div>
                </div>
              </div>
              <ArrowRight
                className="w-4 h-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-all motion-reduce:transition-none shrink-0"
                aria-hidden="true"
              />
            </Link>
          );
        })}

        {/* Member Portals */}
        {validMemberPortals.map((m) => {
          const thumb =
            THUMBNAIL_IMAGES[thumbCounter++ % THUMBNAIL_IMAGES.length];
          const gymId = m.branches?.gym_id;
          const gymName = m.branches?.gyms?.name || "Gym";
          const branchName = m.branches?.name || "Main Branch";

          return (
            <Link
              key={m.id}
              href={`/portal/${gymId}/dashboard`}
              className="group flex items-center justify-between gap-2.5 p-3 rounded-xl border border-border bg-card hover:border-success-border hover:bg-hover/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative w-11 h-11 rounded-[10px] overflow-hidden shrink-0 border border-border bg-muted">
                  <Image
                    src={thumb}
                    alt={gymName}
                    fill
                    sizes="44px"
                    className="object-cover group-hover:scale-105 transition-transform duration-200 motion-reduce:transition-none"
                  />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-success-foreground block leading-tight">
                    Member Portal
                  </span>
                  <h2 className="font-semibold text-foreground text-sm truncate mt-0.5">
                    {gymName}
                  </h2>
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    <span className="inline-flex items-center gap-1 text-[11.5px] text-muted-foreground truncate max-w-[180px]">
                      <MapPin
                        className="w-3 h-3 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="truncate">{branchName}</span>
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-success-bg text-success-foreground border border-success-border shrink-0">
                      <User className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Member</span>
                    </span>
                  </div>
                </div>
              </div>
              <ArrowRight
                className="w-4 h-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-all motion-reduce:transition-none shrink-0"
                aria-hidden="true"
              />
            </Link>
          );
        })}

        {/* Inactive Member Receipt-Only Archives */}
        {inactiveReceiptPortals.map((w) => {
          const thumb =
            THUMBNAIL_IMAGES[thumbCounter++ % THUMBNAIL_IMAGES.length];
          return (
            <Link
              key={`receipt-${w.gym_id}`}
              href={`/portal/${w.gym_id}/payments`}
              className="group flex items-center justify-between gap-2.5 p-3 rounded-xl border border-border bg-card hover:border-warning-border hover:bg-hover/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="relative w-11 h-11 rounded-[10px] overflow-hidden shrink-0 border border-border bg-muted">
                  <Image
                    src={thumb}
                    alt={w.gym_name || "Gym"}
                    fill
                    sizes="44px"
                    className="object-cover group-hover:scale-105 transition-transform duration-200 motion-reduce:transition-none"
                  />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-warning-foreground block leading-tight">
                    Receipt History Only
                  </span>
                  <h2 className="font-semibold text-foreground text-sm truncate mt-0.5">
                    {w.gym_name || "Gym"}
                  </h2>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-warning-bg text-warning-foreground border border-warning-border shrink-0">
                      <User className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Inactive · Receipts Only</span>
                    </span>
                  </div>
                </div>
              </div>
              <ArrowRight
                className="w-4 h-4 text-muted-foreground group-hover:text-foreground group-hover:translate-x-0.5 transition-all motion-reduce:transition-none shrink-0"
                aria-hidden="true"
              />
            </Link>
          );
        })}
      </div>

      {/* Footer Logout Action */}
      <div className="mt-5 pt-4 border-t border-border flex items-center justify-between">
        <form action={logoutAction}>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-[9px] border border-border-strong bg-card hover:bg-hover text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </form>
      </div>
    </AuthSplitLayout>
  );
}
