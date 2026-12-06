import { revalidatePath } from "next/cache";

/**
 * Safely calls Next.js `revalidatePath` while remaining a clean no-op when
 * Server Actions are invoked directly inside Vitest integration tests.
 */
export function safeRevalidatePath(
  originalPath: string,
  type?: "layout" | "page",
): void {
  try {
    revalidatePath(originalPath, type);
  } catch {
    // Outside Next.js request context (e.g. automated integration tests)
  }
}
