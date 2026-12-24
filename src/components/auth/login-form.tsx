"use client";

import { useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircleIcon,
  EyeIcon,
  EyeOffIcon,
  LockIcon,
  LogInIcon,
  UserIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loginAction } from "@/server/actions/auth-actions";

export function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") ?? "/";

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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
    <div className="mx-auto w-full max-w-sm space-y-6">
      <div className="space-y-1.5">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[#00A39D]/30 bg-[#00A39D]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#006D68] dark:text-[#5eead4]">
          Portal Autentikasi
        </div>
        <h2 className="text-2xl font-bold tracking-tight text-foreground">
          Selamat Datang
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Masukkan kredensial akun Anda untuk mengakses dashboard{" "}
          <strong className="text-foreground">AURA</strong>.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="login-username"
            className="block text-xs font-semibold text-foreground"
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
              placeholder="Username"
              className="h-10 rounded-xl pl-9 text-sm"
              disabled={isPending}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="login-password"
            className="block text-xs font-semibold text-foreground"
          >
            Password
          </label>
          <div className="relative">
            <LockIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="login-password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="h-10 rounded-xl pr-10 pl-9 text-sm"
              disabled={isPending}
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Sembunyikan password" : "Lihat password"}
              className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground transition hover:text-foreground"
            >
              {showPassword ? (
                <EyeOffIcon className="size-4" />
              ) : (
                <EyeIcon className="size-4" />
              )}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          disabled={isPending}
          className="h-10 w-full rounded-xl bg-linear-to-r from-[#00A39D] to-[#007F79] font-semibold text-white shadow-md shadow-[#00A39D]/20 transition hover:from-[#008E88] hover:to-[#006B66]"
        >
          <LogInIcon className="size-4" />
          {isPending ? "Memverifikasi..." : "Masuk ke AURA"}
        </Button>
      </form>

      <p className="pt-2 text-center text-[11px] text-muted-foreground">
        AURA : Automation &amp; RPA Analytics - Dashboard
      </p>
    </div>
  );
}
