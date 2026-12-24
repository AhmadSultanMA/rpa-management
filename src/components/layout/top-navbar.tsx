"use client";

import { useState, useTransition } from "react";
import { UserRole } from "@prisma/client";
import { useTheme } from "next-themes";
import {
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  ShieldCheckIcon,
  SunIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { logoutAction } from "@/server/actions/auth-actions";
import { AuraLogo } from "./aura-logo";
import { SidebarNav } from "./sidebar";

export interface ShellPicOption {
  id: string;
  fullName: string;
  role: string;
  team: string;
}

export interface ShellCurrentUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
}

const ROLE_BADGE_CLASS: Record<UserRole, string> = {
  ADMIN:
    "bg-[#00A39D]/15 text-[#006D68] border-[#00A39D]/35 dark:text-[#5eead4]",
  OFFICER:
    "bg-blue-500/15 text-blue-700 border-blue-500/35 dark:text-blue-300",
  REVIEWER:
    "bg-[#F7941D]/15 text-amber-800 border-[#F7941D]/35 dark:text-amber-300",
};

export function TopNavbar({
  pendingConflicts,
  currentUser,
}: {
  pendingConflicts: number;
  currentUser?: ShellCurrentUser | null;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isPending, startTransition] = useTransition();

  return (
    <header className="z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-background px-4 print:hidden">
      <div className="flex items-center gap-2.5">
        <div className="lg:hidden">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger
              render={
                <Button variant="outline" size="icon-sm" aria-label="Open menu" />
              }
            >
              <MenuIcon className="size-4" />
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-0">
              <SheetHeader className="border-b px-4 py-3">
                <SheetTitle className="flex items-center gap-2.5 text-sm font-bold tracking-tight">
                  <AuraLogo size="sm" />
                  <span>AURA</span>
                </SheetTitle>
              </SheetHeader>
              <SidebarNav
                pendingConflicts={pendingConflicts}
                userRole={currentUser?.role}
                onNavigate={() => setMobileOpen(false)}
              />
            </SheetContent>
          </Sheet>
        </div>

        <div className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
          <span className="inline-block size-2 rounded-full bg-emerald-500" />
          <span>BSI IT Operations &amp; Internal Application Services — Single Source of Truth</span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {currentUser && (
          <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-2.5 py-1 text-xs">
            <ShieldCheckIcon className="hidden size-3.5 text-[#00A39D] sm:block" />
            <span className="max-w-36 truncate font-medium text-foreground">
              {currentUser.fullName}
            </span>
            <span
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${ROLE_BADGE_CLASS[currentUser.role]}`}
            >
              {currentUser.role}
            </span>
          </div>
        )}

        <Button
          variant="outline"
          size="xs"
          disabled={isPending}
          aria-label="Logout"
          onClick={() => {
            startTransition(async () => {
              await logoutAction();
            });
          }}
        >
          <LogOutIcon className="size-3.5" />
          <span className="hidden sm:inline">Logout</span>
        </Button>

        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Toggle color theme"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        >
          <SunIcon className="size-4 scale-100 rotate-0 transition-all dark:scale-0 dark:-rotate-90" />
          <MoonIcon className="absolute size-4 scale-0 rotate-90 transition-all dark:scale-100 dark:rotate-0" />
        </Button>
      </div>
    </header>
  );
}
