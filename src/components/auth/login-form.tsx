"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircleIcon, BotIcon, LockIcon, LogInIcon, UserIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { loginAction } from "@/server/actions/auth-actions";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") ?? "/";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await loginAction({ username, password, next: nextPath });
      if (!res.ok) {
        setError(res.error ?? "Login gagal");
        return;
      }
      router.push(res.redirectTo ?? "/");
      router.refresh();
    });
  };

  return (
    <Card className="w-full max-w-md border-[#00A39D]/25 shadow-lg">
      <CardHeader className="space-y-3 border-b bg-linear-to-r from-[#00A39D]/10 via-transparent to-[#F7941D]/10 pb-5">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-[#00A39D] text-white shadow-xs">
            <BotIcon className="size-5" />
          </div>
          <div>
            <div className="text-[11px] font-semibold tracking-wider text-[#00A39D] uppercase">
              Bank Syariah Indonesia
            </div>
            <CardTitle className="text-lg font-bold tracking-tight">
              RPA Management Platform
            </CardTitle>
          </div>
        </div>
        <CardDescription className="text-xs leading-relaxed">
          Masuk menggunakan akun operasional RPA Anda untuk mengakses dashboard, portofolio usecase, dan jadwal robot.
        </CardDescription>
      </CardHeader>

      <CardContent className="pt-5">
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="login-username"
              className="block text-xs font-medium text-foreground"
            >
              Username
            </label>
            <div className="relative">
              <UserIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                autoFocus
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="faiq / andhini / faisal / silvia / hendra"
                className="h-9 pl-9 text-sm"
                disabled={isPending}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-foreground"
            >
              Password
            </label>
            <div className="relative">
              <LockIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan password Anda"
                className="h-9 pl-9 text-sm"
                disabled={isPending}
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={isPending}
            className="h-9 w-full bg-[#00A39D] text-white hover:bg-[#008C87]"
          >
            <LogInIcon className="size-4" />
            {isPending ? "Memverifikasi..." : "Masuk ke Platform"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
