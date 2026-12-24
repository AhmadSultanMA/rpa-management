import { Suspense } from "react";
import {
  ActivityIcon,
  BarChart3Icon,
  BotIcon,
  ShieldCheckIcon,
} from "lucide-react";
import { LoginForm } from "@/components/auth/login-form";
import { AuraLogo } from "@/components/layout/aura-logo";

export default function LoginPage() {
  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-slate-950 p-4 lg:p-8">
      {/* Ambient Aura Glow Background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 -left-40 size-[520px] rounded-full bg-[#00A39D]/25 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-40 -bottom-40 size-[520px] rounded-full bg-[#F7941D]/20 blur-[120px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:28px_28px]"
      />

      <div className="relative z-10 grid w-full max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-white/95 shadow-2xl backdrop-blur-xl dark:bg-card/95 lg:grid-cols-12">
        {/* Left Brand Showcase Panel */}
        <section className="relative flex flex-col justify-between overflow-hidden bg-linear-to-br from-[#005955] via-[#007F79] to-[#003D3B] p-8 text-white lg:col-span-6 lg:p-10">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -right-16 size-64 rounded-full bg-[#00E5DC]/20 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-20 -left-16 size-64 rounded-full bg-[#F7941D]/25 blur-3xl"
          />

          <div className="relative space-y-6">
            <div className="inline-flex items-center gap-3">
              <AuraLogo size="lg" className="ring-2 ring-white/25" />
              <div>
                <div className="text-2xl font-bold tracking-wider text-white">
                  AURA
                </div>
                <div className="text-[11px] font-semibold tracking-widest text-[#FDB94E] uppercase">
                  Bank Syariah Indonesia
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <h1 className="text-2xl font-bold leading-snug tracking-tight lg:text-3xl">
                Automation &amp; RPA Analytics Dashboard
              </h1>
              <p className="max-w-md text-xs leading-relaxed text-teal-100/90 lg:text-sm">
                Platform analitik dan operasional terpusat untuk memantau portofolio usecase, jadwal bot 24 jam, utilisasi server, dan tata kelola lisensi secara real-time.
              </p>
            </div>

            <div className="grid gap-2.5 pt-2 text-xs sm:grid-cols-2 lg:grid-cols-1">
              <div className="flex items-center gap-2.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                <BotIcon className="size-4 shrink-0 text-[#FDB94E]" />
                <span>24h FIFO Bot Scheduler &amp; Server Monitoring</span>
              </div>
              <div className="flex items-center gap-2.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                <BarChart3Icon className="size-4 shrink-0 text-[#5eead4]" />
                <span>Executive Usecase &amp; Fleet Utilization Reports</span>
              </div>
              <div className="flex items-center gap-2.5 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                <ActivityIcon className="size-4 shrink-0 text-[#5eead4]" />
                <span>End-to-End Business Impact &amp; Audit Trail</span>
              </div>
            </div>
          </div>

          <div className="relative mt-8 flex items-center gap-2 border-t border-white/15 pt-4 text-[11px] text-teal-100/80">
            <ShieldCheckIcon className="size-3.5 shrink-0 text-[#FDB94E]" />
            <span>IT Operations &amp; Internal Application Services • Single Source of Truth</span>
          </div>
        </section>

        {/* Right Login Form Panel */}
        <section className="flex flex-col justify-center p-7 sm:p-10 lg:col-span-6">
          <Suspense
            fallback={
              <div className="py-12 text-center text-xs text-muted-foreground">
                Memuat halaman login...
              </div>
            }
          >
            <LoginForm />
          </Suspense>
        </section>
      </div>
    </div>
  );
}
