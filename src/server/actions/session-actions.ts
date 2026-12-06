"use server";

import { revalidatePath } from "next/cache";
import { LOCAL_ADMIN_ACTOR_ID } from "../services/active-pic";

/** Kept as a safe no-op compatibility stub; Local Admin actor is resolved automatically. */
export async function setActivePicAction(): Promise<{ ok: boolean; actorId: string }> {
  revalidatePath("/", "layout");
  return { ok: true, actorId: LOCAL_ADMIN_ACTOR_ID };
}
