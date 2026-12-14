"use server";

import { safeRevalidatePath } from "@/lib/revalidate";
import { getActivePicId } from "../services/active-pic";

/** Compatibility helper returning the currently authenticated user's audit actor ID. */
export async function setActivePicAction(): Promise<{
  ok: boolean;
  actorId: string;
}> {
  const actorId = await getActivePicId();
  safeRevalidatePath("/", "layout");
  return { ok: true, actorId };
}
