import { UserRole } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  hashPassword,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from "@/lib/auth";

describe("Phase 6 — Auth Helpers (bcrypt & jose JWT session)", () => {
  it("hashes and verifies passwords correctly with bcryptjs", async () => {
    const hash = await hashPassword("BsiRpa@2026!");
    expect(hash).not.toBe("BsiRpa@2026!");
    expect(await verifyPassword("BsiRpa@2026!", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });

  it("signs and verifies JWT session tokens and rejects tampered tokens", async () => {
    const user = {
      id: "usr-faiq",
      username: "faiq",
      fullName: "Muhammad Faiq Ardyanto Putro",
      role: UserRole.ADMIN,
      picId: "pic-faiq",
    };

    const token = await signSessionToken(user);
    const decoded = await verifySessionToken(token);
    expect(decoded).toEqual(user);

    // Tampered token must return null
    const tampered = `${token.slice(0, -4)}xxxx`;
    expect(await verifySessionToken(tampered)).toBeNull();
    expect(await verifySessionToken(null)).toBeNull();
  });
});
