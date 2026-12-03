"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ONE_OFF } from "@/lib/list-params";

const LISTS = new Set(["/leads", "/learners", "/quotes", "/connections", "/colleges", "/enrollments", "/activities"]);

/** Notes how each list was last filtered (this tab only), so Back and Cancel can return to it that way. */
export function RememberList() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    if (!LISTS.has(pathname)) return;
    const params = new URLSearchParams(search);
    for (const once of ONE_OFF) params.delete(once);
    sessionStorage.setItem(`list:${pathname}`, params.toString());
  }, [pathname, search]);
  return null;
}

/** A list's address as it was left; any other address unchanged. For click handlers. */
export function asLeft(href: string) {
  const query = LISTS.has(href) ? sessionStorage.getItem(`list:${href}`) : null;
  return query ? `${href}?${query}` : href;
}
