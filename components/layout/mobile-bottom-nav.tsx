"use client";

import Link from "next/link";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { StaffRole } from "@/lib/auth/roles";
import {
  buildBranchHref,
  getMobileBottomNavItems,
  isNavItemActive,
} from "@/lib/navigation/app-nav";
import { MoreHorizontal } from "lucide-react";

interface MobileBottomNavProps {
  gymId: string;
  role: StaffRole;
  moreOpen: boolean;
  onOpenMore: () => void;
}

export function MobileBottomNav({
  gymId,
  role,
  moreOpen,
  onOpenMore,
}: MobileBottomNavProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const currentBranchId = searchParams.get("branchId");

  const items = getMobileBottomNavItems(gymId, role);
  const dashboardPath = `/app/${gymId}/dashboard`;
  const isDashboardCurrent = pathname === dashboardPath;

  // Check if any direct tab (slots 0..3) matches the active pathname
  const directTabActive = items.some(
    (item) => item.action !== "more" && isNavItemActive(pathname, item.href)
  );
  // Highlight More if full-screen More menu is open OR current page only lives under More
  const isMoreActive = moreOpen || !directTabActive;

  return (
    <nav
      aria-label="Mobile bottom navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-card/95 backdrop-blur-md border-t border-border pb-[env(safe-area-inset-bottom)] select-none shadow-[0_-2px_12px_rgba(0,0,0,0.04)] dark:shadow-[0_-2px_12px_rgba(0,0,0,0.28)]"
    >
      <div className="grid grid-cols-5 items-stretch w-full h-16 max-w-lg mx-auto px-1">
        {items.map((item) => {
          if (item.action === "more") {
            return (
              <button
                key={item.id}
                type="button"
                onClick={onOpenMore}
                aria-label="More navigation options"
                aria-expanded={moreOpen}
                className={`min-h-[48px] min-w-0 flex flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30 rounded-xl ${
                  isMoreActive
                    ? "text-primary font-semibold"
                    : "text-muted-foreground hover:text-foreground font-medium"
                }`}
              >
                <MoreHorizontal
                  className="w-5 h-5 shrink-0"
                  strokeWidth={isMoreActive ? 2.2 : 1.85}
                />
                <span
                  className="whitespace-nowrap truncate max-w-full tracking-[-0.01em]"
                  style={{ fontSize: "11px", lineHeight: "1.15" }}
                >
                  More
                </span>
              </button>
            );
          }

          const Icon = item.icon;
          const active = !moreOpen && isNavItemActive(pathname, item.href);
          const targetHref = item.href
            ? buildBranchHref(item.href, currentBranchId)
            : "#";
          // Replace history across primary tab switches when off Dashboard so PWA back goes Dashboard-first
          const shouldReplace =
            Boolean(item.href) && !isDashboardCurrent && pathname !== item.href;

          return (
            <Link
              key={item.id}
              href={targetHref}
              replace={shouldReplace}
              prefetch={true}
              onTouchStart={() => router.prefetch(targetHref)}
              aria-current={active ? "page" : undefined}
              className={`min-h-[48px] min-w-0 flex flex-col items-center justify-center gap-1 px-1 transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/30 rounded-xl ${
                active
                  ? "text-primary font-semibold"
                  : "text-muted-foreground hover:text-foreground font-medium"
              }`}
            >
              <Icon
                className="w-5 h-5 shrink-0"
                strokeWidth={active ? 2.2 : 1.85}
              />
              <span
                className="whitespace-nowrap truncate max-w-full tracking-[-0.01em]"
                style={{ fontSize: "11px", lineHeight: "1.15" }}
              >
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
