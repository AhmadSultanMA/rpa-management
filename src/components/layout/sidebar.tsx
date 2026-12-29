"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { UserRole } from "@prisma/client";
import {
  BarChart3Icon,
  BotIcon,
  ChevronDownIcon,
  FolderKanbanIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  NetworkIcon,
  RefreshCwIcon,
  ServerIcon,
  SettingsIcon,
} from "lucide-react";
import { cn } from "cn";
import { getAllowedNavHrefs } from "@/lib/rbac";

export const INFRA_SUB_ITEMS = [
  { tab: "servers", label: "Server Nodes", icon: ServerIcon },
  { tab: "timeline", label: "Timeline", icon: BotIcon },
  { tab: "licenses", label: "Licenses", icon: KeyRoundIcon },
  { tab: "sftp", label: "SFTP Reference", icon: NetworkIcon },
] as const;

export type InfraTabKey = (typeof INFRA_SUB_ITEMS)[number]["tab"];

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

function resolveInfraActiveTab(rawTab: string | null): InfraTabKey {
  if (rawTab === "timeline" || rawTab === "bot-map") return "timeline";
  if (rawTab === "licenses") return "licenses";
  if (rawTab === "sftp") return "sftp";
  return "servers";
}

function buildInfraTabHref(
  tab: InfraTabKey,
  searchParams: URLSearchParams,
): string {
  const next = new URLSearchParams(searchParams.toString());
  next.set("tab", tab);
  return `/infrastructure?${next.toString()}`;
}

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
        collapsed ? "justify-center px-0" : "justify-between gap-2.5 px-3",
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
      {item.href === "/sync" &&
        pendingConflicts > 0 &&
        (collapsed ? (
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
        ))}
    </Link>
  );
}

function ManageRobotsNavGroup({
  item,
  isOnInfra,
  activeTab,
  searchParams,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  isOnInfra: boolean;
  activeTab: InfraTabKey;
  searchParams: URLSearchParams;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const [expanded, setExpanded] = useState(isOnInfra);
  const [flyoutOpen, setFlyoutOpen] = useState(false);
  const [flyoutPos, setFlyoutPos] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });
  const triggerRef = useRef<HTMLAnchorElement | null>(null);
  const flyoutRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-expand sub-menu whenever user enters /infrastructure
  useEffect(() => {
    if (isOnInfra) {
      queueMicrotask(() => setExpanded(true));
    }
  }, [isOnInfra]);

  // Clear pending flyout close timer on unmount
  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  // Close flyout on Escape or click outside
  useEffect(() => {
    if (!flyoutOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFlyoutOpen(false);
    };
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        flyoutRef.current?.contains(target)
      ) {
        return;
      }
      setFlyoutOpen(false);
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener("mousedown", handleOutside);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("mousedown", handleOutside);
    };
  }, [flyoutOpen]);

  const cancelClose = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const scheduleClose = () => {
    cancelClose();
    closeTimerRef.current = setTimeout(() => setFlyoutOpen(false), 120);
  };

  const openFlyout = () => {
    cancelClose();
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setFlyoutPos({
        top: Math.max(8, Math.min(rect.top, window.innerHeight - 220)),
        left: rect.right + 8,
      });
    }
    setFlyoutOpen(true);
  };

  const defaultInfraHref = buildInfraTabHref("servers", searchParams);

  // ── Collapsed Mode: Icon + Fixed Portal Flyout Popover ──
  if (collapsed) {
    return (
      <>
        <Link
          ref={triggerRef}
          href={defaultInfraHref}
          aria-label={item.label}
          aria-expanded={flyoutOpen}
          title={flyoutOpen ? undefined : item.label}
          onMouseEnter={openFlyout}
          onMouseLeave={scheduleClose}
          onClick={(e) => {
            if (!flyoutOpen) {
              e.preventDefault();
              openFlyout();
            } else {
              setFlyoutOpen(false);
              onNavigate?.();
            }
          }}
          className={cn(
            "relative flex items-center justify-center rounded-lg px-0 py-2 text-sm leading-snug transition-colors",
            isOnInfra
              ? "bg-primary text-primary-foreground font-semibold shadow-xs"
              : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <Icon className="size-4 shrink-0" />
        </Link>

        {flyoutOpen &&
          typeof document !== "undefined" &&
          createPortal(
            <div
              ref={flyoutRef}
              onMouseEnter={cancelClose}
              onMouseLeave={scheduleClose}
              style={{ top: flyoutPos.top, left: flyoutPos.left }}
              className="fixed z-50 w-52 rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg print:hidden"
            >
              <div className="mb-1 border-b px-2.5 py-1.5 text-xs font-semibold text-foreground">
                {item.label}
              </div>
              <div className="flex flex-col gap-0.5">
                {INFRA_SUB_ITEMS.map((sub) => {
                  const SubIcon = sub.icon;
                  const subActive = isOnInfra && activeTab === sub.tab;
                  return (
                    <Link
                      key={sub.tab}
                      href={buildInfraTabHref(sub.tab, searchParams)}
                      onClick={() => {
                        setFlyoutOpen(false);
                        onNavigate?.();
                      }}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors",
                        subActive
                          ? "bg-[#00A39D]/15 font-semibold text-[#006D68] dark:bg-[#00A39D]/20 dark:text-[#5eead4]"
                          : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      <SubIcon className="size-3.5 shrink-0" />
                      <span className="truncate">{sub.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>,
            document.body,
          )}
      </>
    );
  }

  // ── Expanded Mode: Parent Row + Indented Sub-Menu ──
  return (
    <div className="flex flex-col gap-0.5">
      <div
        className={cn(
          "flex items-center rounded-lg transition-colors",
          isOnInfra
            ? "bg-primary/10 text-primary dark:bg-primary/15 dark:text-[#5eead4]"
            : "text-muted-foreground hover:bg-muted hover:text-foreground",
        )}
      >
        <Link
          href={defaultInfraHref}
          onClick={() => {
            setExpanded(true);
            onNavigate?.();
          }}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 pr-1 text-sm leading-snug",
            isOnInfra ? "font-semibold" : "font-medium",
          )}
        >
          <Icon className="size-4 shrink-0" />
          <span className="truncate">{item.label}</span>
        </Link>
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-label={
            expanded
              ? "Tutup sub-menu Manage Robots"
              : "Buka sub-menu Manage Robots"
          }
          aria-expanded={expanded}
          className="mr-1.5 flex size-6 shrink-0 items-center justify-center rounded-md opacity-75 transition hover:bg-background/60 hover:opacity-100"
        >
          <ChevronDownIcon
            className={cn(
              "size-3.5 transition-transform duration-150",
              expanded ? "rotate-0" : "-rotate-90",
            )}
          />
        </button>
      </div>

      {expanded && (
        <div className="ml-5 flex flex-col gap-0.5 border-l border-border/70 py-0.5 pl-2.5">
          {INFRA_SUB_ITEMS.map((sub) => {
            const SubIcon = sub.icon;
            const subActive = isOnInfra && activeTab === sub.tab;
            return (
              <Link
                key={sub.tab}
                href={buildInfraTabHref(sub.tab, searchParams)}
                onClick={onNavigate}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] leading-snug transition-colors",
                  subActive
                    ? "bg-[#00A39D]/15 font-semibold text-[#006D68] dark:bg-[#00A39D]/20 dark:text-[#5eead4]"
                    : "font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <SubIcon className="size-3.5 shrink-0" />
                <span className="truncate">{sub.label}</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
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

  const isOnInfra =
    pathname === "/infrastructure" || pathname.startsWith("/infrastructure/");
  const activeInfraTab = resolveInfraActiveTab(searchParams.get("tab"));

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
        {scrollableItems.map((item) =>
          item.href === "/infrastructure" ? (
            <ManageRobotsNavGroup
              key={item.href}
              item={item}
              isOnInfra={isOnInfra}
              activeTab={activeInfraTab}
              searchParams={searchParams}
              collapsed={collapsed}
              onNavigate={onNavigate}
            />
          ) : (
            <SidebarNavItem
              key={item.href}
              item={item}
              active={isItemActive(item.href)}
              qs={qs}
              pendingConflicts={pendingConflicts}
              collapsed={collapsed}
              onNavigate={onNavigate}
            />
          ),
        )}
      </div>
    </nav>
  );
}
