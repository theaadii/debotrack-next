import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/** Read and cleared by components/flash.tsx. */
export const FLASH_COOKIE = "flash_error";

/**
 * Redirects to `path` and shows `message` there as an error toast. The text travels in a short-lived cookie, never in
 * the URL: the address only gets `?error=1`, so a crafted link can't make the app show words it never said.
 */
export async function redirectWithError(path: string, message: string): Promise<never> {
  (await cookies()).set(FLASH_COOKIE, encodeURIComponent(message.slice(0, 200)), { path: "/", maxAge: 60, sameSite: "strict" });
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=1`);
}
