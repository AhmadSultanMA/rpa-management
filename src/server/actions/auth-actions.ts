"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import {
  clearSessionCookie,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getDefaultHomeRoute, isRouteAllowedForRole } from "@/lib/rbac";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Username wajib diisi").toLowerCase(),
  password: z.string().min(1, "Password wajib diisi"),
  next: z.string().optional(),
});

function sanitizeNextPath(raw?: string): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/login")) {
    return "/";
  }
  return raw;
}

export async function loginAction(
  raw: z.input<typeof loginSchema>,
): Promise<{ ok: boolean; error?: string; redirectTo?: string }> {
  const parsed = loginSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Input login tidak valid",
    };
  }

  const { username, password, next } = parsed.data;

  try {
    const user = await prisma.user.findUnique({
      where: { username },
      select: {
        id: true,
        username: true,
        fullName: true,
        passwordHash: true,
        role: true,
        picId: true,
        isActive: true,
      },
    });

    if (!user) {
      return { ok: false, error: "Username atau password salah." };
    }
    if (!user.isActive) {
      return {
        ok: false,
        error: "Akun Anda sedang dinonaktifkan. Hubungi Administrator.",
      };
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return { ok: false, error: "Username atau password salah." };
    }

    await setSessionCookie({
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
      picId: user.picId,
    });

    const candidate = sanitizeNextPath(next);
    const candidatePathname = candidate.split("?")[0] || "/";
    const redirectTo = isRouteAllowedForRole(user.role, candidatePathname)
      ? candidate
      : getDefaultHomeRoute(user.role);

    return { ok: true, redirectTo };
  } catch (err) {
    console.error("[auth] Login error:", err);
    return {
      ok: false,
      error: "Gagal terhubung ke database autentikasi. Periksa koneksi PostgreSQL.",
    };
  }
}

export async function logoutAction(): Promise<void> {
  await clearSessionCookie();
  redirect("/login");
}
