import { cookies } from "next/headers";

export const ACTIVE_PIC_COOKIE = "rpa_active_pic_id";

export async function getActivePicId(): Promise<string | null> {
  const store = await cookies();
  return store.get(ACTIVE_PIC_COOKIE)?.value ?? null;
}
