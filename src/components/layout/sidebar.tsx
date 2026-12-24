"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { UserRole } from "@prisma/client";
import {
  BarChart3Icon,
  FolderKanbanIcon,
  LayoutDashboardIcon,
  RefreshCwIcon,
  ServerIcon,
  SettingsIcon,
} from "lucide-react";
import { cn } from "cn";
import { getAllowedNavHrefs } from "@/lib/rbac";

export const NAV_ITEMS = [
  {
    href: "/",
    label: "Executive Dashboard",
    shortLabel: "Dashboard",
    icon: LayoutDashboardIcon,
    preserveFilters: true,
  },
  {
    href: "/projects",
    label: "Manage Usecase",
    shortLabel: "Manage RPA",
    icon: FolderKanbanIcon,
    preserveFilters: true,
  },
  {
    href: "/infrastructure",
    label: "Manage Robots",
    shortLabel: "IP RPA & SFTP",
    icon: ServerIcon,
    preserveFilters: true,
  },
  {
    href: "/reports",
    label: "Reports",
    shortLabel: "Reports",
    icon: BarChart3Icon,
    preserveFilters: true,
  },
  {
    href: "/sync",
    label: "Excel Import / Sync",
    shortLabel: "Sync & Audit",
    icon: RefreshCwIcon,
    preserveFilters: false,
  },
  {
    href: "/settings",
    label: "Governance Settings",
    shortLabel: "Settings",
    icon: SettingsIcon,
    preserveFilters: false,
  },
] as const;

type NavItem = (typeof NAV_ITEMS)[number];

function SidebarNavItem({
  item,
  active,
  qs,
  pendingConflicts,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  qs: string;
  pendingConflicts: number;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const targetHref =
    item.preserveFilters && qs ? `${item.href}?${qs}` : item.href;

  return (
    <Link
      href={targetHref}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      aria-label={item.label}
      className={cn(
        "relative flex items-center rounded-lg py-2 text-sm leading-snug transition-colors",
        collapsed
          ? "justify-center px-0"
          : "justify-between gap-2.5 px-3",
        active
          ? "bg-primary text-primary-foreground font-semibold shadow-xs"
          : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <span
        className={cn(
          "flex items-center truncate",
          collapsed ? "justify-center" : "gap-2.5",
        )}
      >
        <Icon className="size-4 shrink-0" />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </span>
      {item.href === "/sync" && pendingConflicts > 0 && (
        collapsed ? (
          <span
            aria-hidden="true"
            className={cn(
              "absolute top-1.5 right-2.5 size-2 rounded-full",
              active ? "bg-primary-foreground" : "bg-rose-500",
            )}
          />
        ) : (
          <span
            className={cn(
              "rounded-full px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums",
              active
                ? "bg-primary-foreground/20 text-primary-foreground"
                : "bg-rose-500/15 text-rose-600 dark:text-rose-300",
            )}
          >
            {pendingConflicts}
          </span>
        )
      )}
    </Link>
  );
}

export function SidebarNav({
  pendingConflicts = 0,
  userRole = null,
  collapsed = false,
  onNavigate,
}: {
  pendingConflicts?: number;
  userRole?: UserRole | null;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const qs = searchParams.toString();
  const allowedHrefs = getAllowedNavHrefs(userRole);
  const visibleItems = NAV_ITEMS.filter((item) => allowedHrefs.has(item.href));

  const pinnedDashboard = visibleItems.find((item) => item.href === "/");
  const scrollableItems = visibleItems.filter((item) => item.href !== "/");

  const isItemActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <nav className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {pinnedDashboard && (
        <div
          className={cn(
            "shrink-0 border-b border-border/50 py-2",
            collapsed ? "px-2" : "px-3",
          )}
        >
          <SidebarNavItem
            item={pinnedDashboard}
            active={isItemActive(pinnedDashboard.href)}
            qs={qs}
            pendingConflicts={pendingConflicts}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        </div>
      )}
      <div
        className={cn(
          "flex flex-1 flex-col gap-1 overflow-y-auto py-2",
          collapsed ? "px-2" : "px-3",
        )}
      >
        {scrollableItems.map((item) => (
          <SidebarNavItem
            key={item.href}
            item={item}
            active={isItemActive(item.href)}
            qs={qs}
            pendingConflicts={pendingConflicts}
            collapsed={collapsed}
            onNavigate={onNavigate}
          />
        ))}
      </div>
    </nav>
  );
}
