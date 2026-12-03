import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PAGE_SIZE_COOKIE, pageSizeFrom } from "@/lib/list-params";

export const getPageSize = async () => pageSizeFrom((await cookies()).get(PAGE_SIZE_COOKIE)?.value);

/** A page past the end (bigger page size, rows deleted, old address) goes to the last page instead of looking empty. */
export function clampPage(page: number, total: number, pageSize: number, hrefFor: (page: number) => string, saved?: string | string[]) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (page <= last) return;
  const to = hrefFor(last);
  // Deleting the only row of the last page lands here: the "Deleted." message goes along.
  redirect(typeof saved === "string" ? `${to}${to.includes("?") ? "&" : "?"}saved=${encodeURIComponent(saved)}` : to);
}
