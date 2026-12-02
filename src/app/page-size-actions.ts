"use server";

import { cookies } from "next/headers";
import { redirect, RedirectType } from "next/navigation";
import { PAGE_SIZE_COOKIE, pageSizeFrom } from "@/lib/list-params";

/**
 * Remembers the rows-per-page choice in this browser; setting a cookie in an action also re-renders the list.
 * `firstPage` (the list's address without ?page=) is sent when the person was on a later page.
 */
export async function setPageSizeAction(size: number, firstPage?: string) {
  (await cookies()).set(PAGE_SIZE_COOKIE, String(pageSizeFrom(size)), { path: "/", maxAge: 365 * 86400, sameSite: "lax", httpOnly: true });
  // Only an address inside this app: one path segment, then an optional query.
  if (firstPage && /^\/[a-z]+(\?|$)/.test(firstPage)) redirect(firstPage, RedirectType.replace);
}
