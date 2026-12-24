import { Suspense } from "react";
import { connection } from "next/server";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { GlobalFilterBar } from "@/components/layout/global-filter-bar";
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
    <div className="flex h-screen w-full overflow-hidden print:block print:h-auto print:overflow-visible">
      <AppSidebar
        pendingConflicts={shell.pendingConflicts}
        userRole={currentUser?.role}
      />

      <div className="flex h-screen min-w-0 flex-1 flex-col overflow-hidden print:block print:h-auto print:overflow-visible">
        <TopNavbar
          pendingConflicts={shell.pendingConflicts}
          currentUser={currentUser}
        />
        <GlobalFilterBar
          pics={shell.pics}
          projects={shell.projects}
          units={shell.units}
        />
        <main className="min-w-0 flex-1 overflow-y-auto p-4 md:p-6 print:overflow-visible print:p-0">
          {children}
        </main>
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
