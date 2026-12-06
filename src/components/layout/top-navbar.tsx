"use client";

import { useState } from "react";
import { useTheme } from "next-themes";
import {
  BotIcon,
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
import { SidebarNav } from "./sidebar";

export interface ShellPicOption {
  id: string;
  fullName: string;
  role: string;
  team: string;
}

export function TopNavbar({
  pendingConflicts,
}: {
  pendingConflicts: number;
}) {
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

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
        <div className="hidden items-center gap-1.5 rounded-lg border bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground sm:flex">
          <ShieldCheckIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" />
          <span className="font-medium text-foreground">Local Admin</span>
        </div>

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
