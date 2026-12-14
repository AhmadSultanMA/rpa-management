import { UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const SESSION_COOKIE_NAME = "rpa_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

export interface SessionUser {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  picId: string | null;
}

function getJwtSecret(): Uint8Array {
  const secret =
    process.env.AUTH_SECRET?.trim() ||
    "bsi-rpa-management-dev-secret-change-in-production";
  return new TextEncoder().encode(secret);
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(
  plain: string,
  hash: string,
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export async function signSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    username: user.username,
    fullName: user.fullName,
    role: user.role,
    picId: user.picId,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getJwtSecret());
}

export async function verifySessionToken(
  token: string | undefined | null,
): Promise<SessionUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    });
    const id = typeof payload.sub === "string" ? payload.sub : null;
    const username =
      typeof payload.username === "string" ? payload.username : null;
    const fullName =
      typeof payload.fullName === "string" ? payload.fullName : null;
    const role = payload.role as UserRole | undefined;
    const picId = typeof payload.picId === "string" ? payload.picId : null;

    if (
      !id ||
      !username ||
      !fullName ||
      !role ||
      !Object.values(UserRole).includes(role)
    ) {
      return null;
    }

    return { id, username, fullName, role, picId };
  } catch {
    return null;
  }
}

function shouldUseSecureCookie(): boolean {
  if (process.env.COOKIE_SECURE === "false") return false;
  if (process.env.COOKIE_SECURE === "true") return true;
  return process.env.NODE_ENV === "production";
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const token = await signSessionToken(user);
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(),
    path: "/",
    maxAge: 0,
  });
}

let __testSessionOverride: SessionUser | null | undefined = undefined;

/** Used only by automated Vitest suites to bind Server Actions to a specific test SessionUser. */
export function __setSessionUserForTests(
  user: SessionUser | null | undefined,
): void {
  __testSessionOverride = user;
}

export async function getCurrentUser(): Promise<SessionUser | null> {
  if (__testSessionOverride !== undefined) {
    return __testSessionOverride;
  }
  try {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE_NAME)?.value;
    return await verifySessionToken(token);
  } catch {
    return null;
  }
}

export async function requireAuth(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/login");
  }
  return user;
}
