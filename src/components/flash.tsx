"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

const MESSAGES: Record<string, string> = {
  created: "Created.",
  updated: "Saved.",
  deleted: "Deleted.",
  saved: "Saved.",
  imported: "Import finished.",
  password: "Password changed.",
  sent: "Login details emailed.",
};

/** Shows a toast for `?saved=…` (set by an action's redirect), then removes it from the address. */
export function Flash() {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const saved = params.get("saved");
  const problem = params.get("error");

  useEffect(() => {
    if (!saved && !problem) return;
    // One fixed id: when dev StrictMode runs this effect twice, the second toast replaces the first.
    if (problem) toast.error(problem.slice(0, 200), { id: "flash" });
    else if (saved) toast.success(MESSAGES[saved] ?? "Done.", { id: "flash" });
    const next = new URLSearchParams(params.toString());
    next.delete("saved");
    next.delete("error");
    router.replace(next.size ? `${pathname}?${next}` : pathname, { scroll: false });
  }, [saved, problem, params, pathname, router]);

  return null;
}
