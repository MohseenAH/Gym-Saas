import type { ComponentType, CSSProperties } from "react";
import { StaffRole } from "@/lib/auth/roles";
import { Capability, hasCapability } from "@/lib/auth/capabilities";
import {
  LayoutDashboard,
  Users,
  IdCard,
  CalendarCheck,
  Receipt,
  TrendingDown,
  FileSpreadsheet,
  PhoneCall,
  ShieldCheck,
  Building2,
  Bell,
  Settings,
  HelpCircle,
  Home,
} from "lucide-react";

export type AppNavIcon = ComponentType<{
  className?: string;
  style?: CSSProperties;
  strokeWidth?: number;
}>;

export type AppNavId =
  | "dashboard"
  | "members"
  | "memberships"
  | "attendance"
  | "payments"
  | "expenses"
  | "reports"
  | "follow-ups"
  | "staff"
  | "branches"
  | "notices"
  | "settings"
  | "help-support";

export interface AppNavItem {
  id: AppNavId;
  label: string;
  href?: string;
  action?: "help-support";
  icon: AppNavIcon;
  capability?: Capability;
  section: "main" | "footer";
}

export interface MobileBottomNavItem {
  id: string;
  label: string;
  href?: string;
  action?: "more";
  icon: AppNavIcon;
  matchHrefs?: string[];
}

/**
 * Single reversible flag to temporarily hide & disable the Notices feature
 * across navigation, topbar/settings links, and `/app/[gymId]/notices`.
 * Set to `true` to re-enable everywhere in one step.
 */
export const NOTICES_ENABLED = false;

/**
 * Single reversible flag to temporarily hide & disable the un-wired Offers UI
 * for Pilot #1 (`I-04` / `MS-14`). Keeps `lib/actions/offers.ts`, DB tables,
 * and manual flat `Discount ₹` inputs intact. Set to `true` to re-enable.
 */
export const OFFERS_ENABLED = false;

/**
 * Single flat navigation source of truth shared across Desktop Sidebar,
 * Mobile Bottom Navigation, Mobile Full-Screen More Menu, and Global Quick Search.
 */
export function getAppNavItems(gymId: string): AppNavItem[] {
  return [
    {
      id: "dashboard",
      label: "Dashboard",
      href: `/app/${gymId}/dashboard`,
      icon: LayoutDashboard,
      section: "main",
    },
    {
      id: "members",
      label: "Members",
      href: `/app/${gymId}/members`,
      icon: Users,
      capability: "members:view",
      section: "main",
    },
    {
      id: "memberships",
      label: "Memberships",
      href: `/app/${gymId}/memberships`,
      icon: IdCard,
      capability: "members:view",
      section: "main",
    },
    {
      id: "attendance",
      label: "Attendance",
      href: `/app/${gymId}/attendance`,
      icon: CalendarCheck,
      capability: "attendance:record",
      section: "main",
    },
    {
      id: "payments",
      label: "Payments",
      href: `/app/${gymId}/payments`,
      icon: Receipt,
      capability: "payments:record",
      section: "main",
    },
    {
      id: "expenses",
      label: "Expenses",
      href: `/app/${gymId}/expenses`,
      icon: TrendingDown,
      capability: "expenses:manage",
      section: "main",
    },
    {
      id: "reports",
      label: "Reports",
      href: `/app/${gymId}/reports`,
      icon: FileSpreadsheet,
      capability: "reports:view",
      section: "main",
    },
    {
      id: "follow-ups",
      label: "Follow-Ups & Dues",
      href: `/app/${gymId}/follow-ups`,
      icon: PhoneCall,
      capability: "members:view",
      section: "main",
    },
    {
      id: "staff",
      label: "Staff & Team",
      href: `/app/${gymId}/staff`,
      icon: ShieldCheck,
      capability: "staff:manage",
      section: "main",
    },
    {
      id: "branches",
      label: "Branches",
      href: `/app/${gymId}/branches`,
      icon: Building2,
      capability: "branches:manage",
      section: "main",
    },
    ...(NOTICES_ENABLED
      ? [
          {
            id: "notices" as const,
            label: "Notices",
            href: `/app/${gymId}/notices`,
            icon: Bell,
            capability: "notices:view" as const,
            section: "main" as const,
          },
        ]
      : []),
    {
      id: "settings",
      label: "Settings",
      href: `/app/${gymId}/settings`,
      icon: Settings,
      capability: "settings:manage",
      section: "main",
    },
    {
      id: "help-support",
      label: "Help & Support",
      action: "help-support",
      icon: HelpCircle,
      section: "footer",
    },
  ];
}

export function getPermittedNavItems(gymId: string, role: StaffRole): AppNavItem[] {
  return getAppNavItems(gymId).filter((item) => {
    if (!item.capability) return true;
    return hasCapability(role, item.capability);
  });
}

/**
 * Returns persistent mobile bottom navigation items with Attendance centered.
 * Respects role capabilities and hides Notices while NOTICES_ENABLED is false.
 */
export function getMobileBottomNavItems(
  gymId: string,
  role: StaffRole
): MobileBottomNavItem[] {
  const slot4CanPayments = hasCapability(role, "payments:record");
  const slot2CanMembers = hasCapability(role, "members:view");
  const slot3CanAttendance = hasCapability(role, "attendance:record");

  const homeItem: MobileBottomNavItem = {
    id: "home",
    label: "Home",
    href: `/app/${gymId}/dashboard`,
    icon: Home,
    matchHrefs: [`/app/${gymId}/dashboard`],
  };

  const slot2Item: MobileBottomNavItem | null = slot2CanMembers
    ? {
        id: "members",
        label: "Members",
        href: `/app/${gymId}/members`,
        icon: Users,
        matchHrefs: [`/app/${gymId}/members`],
      }
    : NOTICES_ENABLED
      ? {
          id: "notices",
          label: "Notices",
          href: `/app/${gymId}/notices`,
          icon: Bell,
          matchHrefs: [`/app/${gymId}/notices`],
        }
      : null;

  const centerAttendanceItem: MobileBottomNavItem = slot3CanAttendance
    ? {
        id: "attendance",
        label: "Attendance",
        href: `/app/${gymId}/attendance`,
        icon: CalendarCheck,
        matchHrefs: [`/app/${gymId}/attendance`],
      }
    : {
        id: "memberships",
        label: "Plans",
        href: `/app/${gymId}/memberships`,
        icon: IdCard,
        matchHrefs: [`/app/${gymId}/memberships`],
      };

  const slot4Item: MobileBottomNavItem | null = slot4CanPayments
    ? {
        id: "payments",
        label: "Payments",
        href: `/app/${gymId}/payments`,
        icon: Receipt,
        matchHrefs: [`/app/${gymId}/payments`],
      }
    : NOTICES_ENABLED
      ? {
          id: "notices",
          label: "Notices",
          href: `/app/${gymId}/notices`,
          icon: Bell,
          matchHrefs: [`/app/${gymId}/notices`],
        }
      : null;

  return [
    homeItem,
    ...(slot2Item ? [slot2Item] : []),
    centerAttendanceItem,
    ...(slot4Item ? [slot4Item] : []),
    {
      id: "more",
      label: "More",
      action: "more",
      icon: Home, // Replaced in MobileBottomNav with MoreHorizontal
    },
  ];
}

export function isNavItemActive(pathname: string, href?: string): boolean {
  if (!href) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function buildBranchHref(href: string, branchId?: string | null): string {
  if (!branchId || branchId === "all") return href;
  return `${href}?branchId=${encodeURIComponent(branchId)}`;
}

export function getPageTitleFromPathname(pathname: string): string {
  if (/\/app\/[^/]+\/members\/[^/]+$/.test(pathname)) return "Member Profile";
  if (/\/app\/[^/]+\/expenses\/all$/.test(pathname)) return "Expenses Ledger";
  if (/\/app\/[^/]+\/reports\/financial$/.test(pathname)) return "Financial Reports";
  if (/\/app\/[^/]+\/follow-ups(\/|$)/.test(pathname)) return "Follow-Ups & Dues";
  if (/\/app\/[^/]+\/memberships(\/|$)/.test(pathname)) return "Memberships";
  if (/\/app\/[^/]+\/attendance(\/|$)/.test(pathname)) return "Attendance";
  if (/\/app\/[^/]+\/payments(\/|$)/.test(pathname)) return "Payments";
  if (/\/app\/[^/]+\/expenses(\/|$)/.test(pathname)) return "Expenses";
  if (/\/app\/[^/]+\/reports(\/|$)/.test(pathname)) return "Reports";
  if (/\/app\/[^/]+\/members(\/|$)/.test(pathname)) return "Members";
  if (/\/app\/[^/]+\/staff(\/|$)/.test(pathname)) return "Staff & Team";
  if (/\/app\/[^/]+\/branches(\/|$)/.test(pathname)) return "Branches";
  if (/\/app\/[^/]+\/notices(\/|$)/.test(pathname)) return "Notices";
  if (/\/app\/[^/]+\/settings(\/|$)/.test(pathname)) return "Settings";
  return "Dashboard";
}
