"use client";

import { useEffect, useState } from "react";
import type { UserRole } from "@prisma/client";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { cn } from "cn";
import { AuraLogo } from "./aura-logo";
import { SidebarNav } from "./sidebar";

const STORAGE_KEY = "rpa-sidebar-collapsed";

export function AppSidebar({
  pendingConflicts = 0,
  userRole = null,
}: {
  pendingConflicts?: number;
  userRole?: UserRole | null;
}) {
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === "true") {
        // Defer state sync to avoid synchronous setState inside effect warning
        queueMicrotask(() => setCollapsed(true));
      }
    } catch {
      // Ignore storage access errors (private mode / strict policies)
    }
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, String(next));
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  };

  return (
    <aside
      className={cn(
        "relative hidden h-screen shrink-0 flex-col border-r bg-card transition-[width] duration-200 lg:flex print:hidden",
        collapsed ? "w-[72px]" : "w-64",
      )}
    >
      {/* Brand Header (always pinned) */}
      <div
        className={cn(
          "flex h-14 shrink-0 items-center border-b",
          collapsed ? "justify-center px-2" : "gap-2.5 px-4",
        )}
      >
        <AuraLogo
          size="md"
          className={collapsed ? "" : "shadow-emerald-900/20"}
        />
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <div className="truncate text-sm font-bold tracking-wide text-foreground">
              AURA
            </div>
            <div className="truncate text-[10.5px] font-medium text-muted-foreground">
              Automation &amp; RPA Analytics
            </div>
          </div>
        )}
      </div>

      {/* Collapse / Expand Toggle Button on Sidebar Edge */}
      <button
        type="button"
        onClick={toggleCollapsed}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={collapsed ? "Maximize Sidebar" : "Minimize Sidebar"}
        className="absolute top-[16px] -right-3 z-40 flex size-6 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-xs transition hover:border-primary hover:text-primary"
      >
        {collapsed ? (
          <ChevronRightIcon className="size-3.5" />
        ) : (
          <ChevronLeftIcon className="size-3.5" />
        )}
      </button>

      {/* Pinned Executive Dashboard + Scrollable Remaining Menu */}
      <SidebarNav
        pendingConflicts={pendingConflicts}
        userRole={userRole}
        collapsed={collapsed}
      />

      {/* Footer (always pinned at bottom) */}
      <div
        className={cn(
          "shrink-0 border-t py-3 text-[11px] text-muted-foreground",
          collapsed ? "px-1 text-center font-mono text-[10px]" : "px-3",
        )}
        title={collapsed ? "PostgreSQL • Prisma 6 • Sync Ready" : undefined}
      >
        {collapsed ? "PG19" : "PostgreSQL • Prisma 6 • Sync Ready"}
      </div>
    </aside>
  );
}
