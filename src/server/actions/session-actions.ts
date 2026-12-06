"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { ACTIVE_PIC_COOKIE } from "../services/active-pic";

export async function setActivePicAction(picId: string): Promise<{ ok: boolean }> {
  const store = await cookies();
  if (!picId) {
    store.delete(ACTIVE_PIC_COOKIE);
  } else {
    store.set(ACTIVE_PIC_COOKIE, picId, {
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
      sameSite: "lax",
    });
  }
  revalidatePath("/", "layout");
  return { ok: true };
}
