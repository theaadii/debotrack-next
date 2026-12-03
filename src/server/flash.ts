import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

/** Read and cleared by components/flash.tsx. */
export const FLASH_COOKIE = "flash_error";

/**
 * After deleting a row: back to the list at `path` filtered as it was, when the button was pressed on that list.
 */
export async function backToList(path: string, saved: string): Promise<never> {
  const from = (await headers()).get("referer");
  const url = from && URL.canParse(from) ? new URL(from) : null;
  const params = new URLSearchParams(url?.pathname === path ? url.search : "");
  params.delete("error");
  params.set("saved", saved);
  redirect(`${path}?${params}`);
}

/**
 * Redirects to `path` and shows `message` there as an error toast. The text travels in a short-lived cookie, never in
 * the URL: the address only gets `?error=1`, so a crafted link can't make the app show words it never said.
 */
export async function redirectWithError(path: string, message: string): Promise<never> {
  (await cookies()).set(FLASH_COOKIE, message.slice(0, 200), { path: "/", maxAge: 60, sameSite: "strict" });
  redirect(`${path}${path.includes("?") ? "&" : "?"}error=1`);
}
