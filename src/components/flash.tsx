"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { asLeft } from "@/components/list/remember-list";

const MESSAGES: Record<string, string> = {
  created: "Created.",
  updated: "Saved.",
  deleted: "Deleted.",
  saved: "Saved.",
  imported: "Import finished.",
  password: "Password changed.",
  sent: "Login details emailed.",
};

/** Set by redirectWithError (server/flash.ts): the error text, so it never has to be in the URL. */
const FLASH_COOKIE = "flash_error";

function takeFlashError(): string | null {
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${FLASH_COOKIE}=`));
  if (!hit) return null;
  document.cookie = `${FLASH_COOKIE}=; Max-Age=0; path=/`;
  return decodeURIComponent(hit.slice(FLASH_COOKIE.length + 1)) || null;
}

/**
 * Shows a toast for `?saved=…` (a fixed message per code) or `?error=1` (the text the action left in a cookie), then
 * removes them from the address. An `?error=` without that cookie (a crafted link) shows nothing.
 */
export function Flash() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const saved = params.get("saved");
  const problem = params.get("error");

  useEffect(() => {
    if (!saved && !problem) return;
    // One fixed id: when dev StrictMode runs this effect twice, the second toast replaces the first.
    const message = problem ? takeFlashError() : null;
    if (message) toast.error(message, { id: "flash" });
    else if (saved && !problem) toast.success(MESSAGES[saved] ?? "Done.", { id: "flash" });
    const next = new URLSearchParams(params.toString());
    next.delete("saved");
    next.delete("error");
    // Nothing else in the address: a list (after a save or delete) comes back filtered the way it was left.
    router.replace(next.size ? `${pathname}?${next}` : asLeft(pathname), { scroll: false });
  }, [saved, problem, params, pathname, router]);

  return null;
}
