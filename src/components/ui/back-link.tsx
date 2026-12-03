"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { confirmLeave } from "@/components/ui/confirm";

/** "← Back" in a page header. On a form with unsaved changes (see useFormBehaviour) it asks first. */
export function BackLink({ href }: { href: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      onClick={async (e) => {
        // Only a form on screen: pages left earlier stay mounted, hidden, with their half-typed forms.
        if (![...document.querySelectorAll("form[data-dirty]")].some((f) => f.checkVisibility())) return;
        e.preventDefault();
        if (await confirmLeave()) router.push(href);
      }}
      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-border px-3 text-sm font-semibold hover:bg-muted"
    >
      <ArrowLeft size={16} aria-hidden /> Back
    </Link>
  );
}
