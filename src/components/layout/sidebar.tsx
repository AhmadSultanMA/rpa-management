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

export function SidebarNav({
  pendingConflicts = 0,
  userRole = null,
  onNavigate,
}: {
  pendingConflicts?: number;
  userRole?: UserRole | null;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const qs = searchParams.toString();
  const allowedHrefs = getAllowedNavHrefs(userRole);
  const visibleItems = NAV_ITEMS.filter((item) => allowedHrefs.has(item.href));

  return (
    <nav className="flex flex-col gap-1 px-3 py-2">
      {visibleItems.map((item) => {
        const active =
          item.href === "/"
            ? pathname === "/"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icon = item.icon;
        const targetHref =
          item.preserveFilters && qs ? `${item.href}?${qs}` : item.href;

        return (
          <Link
            key={item.href}
            href={targetHref}
            onClick={onNavigate}
            className={cn(
              "flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm leading-snug transition-colors",
              active
                ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Icon className="size-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </span>
            {item.href === "/sync" && pendingConflicts > 0 && (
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
            )}
          </Link>
        );
      })}
    </nav>
  );
}
