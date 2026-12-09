"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { listHref, listQuery, LISTS } from "@/lib/list-memory";

/**
 * Notes how each list was last filtered (this tab only), so Back, Cancel and breadcrumbs can return to it that way.
 * Opening a list fresh (sidebar, "Clear all filters") notes it as unfiltered. Browser Back/Forward needs none of this:
 * the history entry already holds the exact address.
 */
export function RememberList() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    if (!LISTS.has(pathname)) return;
    // Landed from a save or delete (…?saved=…): Flash swaps in the remembered address next, so keep what is stored.
    const params = new URLSearchParams(search);
    if (params.has("saved") || params.has("error")) return;
    sessionStorage.setItem(`list:${pathname}`, listQuery(search));
  }, [pathname, search]);
  return null;
}

/** A list's address as it was left; any other address unchanged. Reads storage, so only for click handlers and effects. */
export function asLeft(href: string) {
  return listHref(href, sessionStorage.getItem(`list:${href}`));
}

/**
 * A link to a list (breadcrumbs) that, on a plain click, opens it filtered the way it was left. The href stays the
 * plain list, so it renders the same on the server, and a new-tab or copied link is the fresh list.
 */
export function ListLink({ href, onClick, ...props }: { href: string } & Omit<React.ComponentProps<typeof Link>, "href">) {
  const router = useRouter();
  return (
    <Link
      href={href}
      {...props}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return; // the caller's handler took over
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // opening in a new tab
        const to = asLeft(href);
        if (to === href) return;
        e.preventDefault();
        router.push(to);
      }}
    />
  );
}
