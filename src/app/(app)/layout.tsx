import { Suspense } from "react";
import { connection } from "next/server";
import { BotIcon } from "lucide-react";
import { GlobalFilterBar } from "@/components/layout/global-filter-bar";
import { SidebarNav } from "@/components/layout/sidebar";
import { TopNavbar } from "@/components/layout/top-navbar";
import { getCurrentUser } from "@/lib/auth";
import { getAppShellData } from "@/server/services/queries";

async function DynamicShell({ children }: { children: React.ReactNode }) {
  await connection();
  const [shell, currentUser] = await Promise.all([
    getAppShellData(),
    getCurrentUser(),
  ]);

  return (
    <div className="flex min-h-screen w-full">
      <aside className="hidden w-64 shrink-0 flex-col border-r bg-card/50 lg:flex">
        <div className="flex h-14 items-center gap-2.5 border-b px-4">
          <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <BotIcon className="size-4" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight">RPA Platform</div>
            <div className="text-[11px] text-muted-foreground">Project &amp; Bot Ops</div>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto py-2">
          <SidebarNav
            pendingConflicts={shell.pendingConflicts}
            userRole={currentUser?.role}
          />
        </div>
        <div className="border-t p-3 text-[11px] text-muted-foreground">
          PostgreSQL • Prisma 6 • Sync Ready
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <TopNavbar
          pendingConflicts={shell.pendingConflicts}
          currentUser={currentUser}
        />
        <GlobalFilterBar
          pics={shell.pics}
          projects={shell.projects}
          units={shell.units}
        />
        <main className="min-w-0 flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}

export default function AppGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
          Loading RPA Management Platform...
        </div>
      }
    >
      <DynamicShell>{children}</DynamicShell>
    </Suspense>
  );
}
