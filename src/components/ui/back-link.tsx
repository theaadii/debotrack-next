"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { confirmLeave } from "@/components/ui/confirm";
import { asLeft } from "@/components/list/remember-list";

/** "← Back" in a page header. On a form (see useFormBehaviour) or other page part marked `data-dirty` it asks first. */
export function BackLink({ href }: { href: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onClick={async (e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return; // opening in a new tab
        // Only one on screen: pages left earlier stay mounted, hidden, with their half-typed forms.
        const unsaved = [...document.querySelectorAll("[data-dirty]")].some((f) => f.checkVisibility());
        const to = asLeft(href); // a list comes back filtered the way it was left
        if (!unsaved && to === href) return;
        e.preventDefault();
        if (!unsaved || (await confirmLeave())) router.push(to);
      }}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border px-3 text-sm font-semibold hover:bg-muted"
    >
      <ArrowLeft size={16} aria-hidden /> Back
    </Link>
  );
}
