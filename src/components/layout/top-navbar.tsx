"use client";

import { useState, useTransition } from "react";
import { useTheme } from "next-themes";
import {
  BotIcon,
  MenuIcon,
  MoonIcon,
  SunIcon,
  UserCheckIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { setActivePicAction } from "@/server/actions/session-actions";
import { SidebarNav } from "./sidebar";

export interface ShellPicOption {
  id: string;
  fullName: string;
  role: string;
  team: string;
}

export function TopNavbar({
  pics,
  activePicId,
  pendingConflicts,
}: {
  pics: ShellPicOption[];
  activePicId: string | null;
  pendingConflicts: number;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const [isPending, startTransition] = useTransition();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handlePicChange = (nextId: string) => {
    startTransition(async () => {
      await setActivePicAction(nextId);
      const chosen = pics.find((p) => p.id === nextId);
      toast.success(
        chosen
          ? `Acting as ${chosen.fullName} (Audit Log active)`
          : "Cleared active PIC",
      );
    });
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b bg-background/95 px-4 backdrop-blur-xs">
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
                <SheetTitle className="flex items-center gap-2 text-sm font-semibold">
                  <BotIcon className="size-4 text-emerald-500" />
                  RPA Management Platform
                </SheetTitle>
              </SheetHeader>
              <SidebarNav
                pendingConflicts={pendingConflicts}
                onNavigate={() => setMobileOpen(false)}
              />
            </SheetContent>
          </Sheet>
        </div>

        <div className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
          <span className="inline-block size-2 rounded-full bg-emerald-500" />
          <span>BSI IT Wholesale &amp; Automation — Single Source of Truth</span>
        </div>
      </div>

      <div className="flex items-center gap-2">
        {/* Active PIC Selector (Decision #3 — SyncAuditLog attribution without login) */}
        <label className="flex items-center gap-1.5 rounded-lg border bg-muted/40 px-2.5 py-1 text-xs">
          <UserCheckIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          <span className="hidden text-muted-foreground md:inline">Acting as:</span>
          <select
            value={activePicId ?? ""}
            disabled={isPending}
            onChange={(e) => handlePicChange(e.target.value)}
            aria-label="Active PIC Selector"
            className="max-w-44 bg-transparent font-medium text-foreground outline-none"
          >
            <option value="">System / Unspecified</option>
            {pics.map((p) => (
              <option key={p.id} value={p.id} className="bg-popover text-popover-foreground">
                {p.fullName} ({p.team})
              </option>
            ))}
          </select>
        </label>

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
