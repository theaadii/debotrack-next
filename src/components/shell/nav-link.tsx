"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function NavLink({
  href,
  label,
  children,
  also = [],
}: {
  href: string;
  label: string;
  children: React.ReactNode;
  also?: string[];
}) {
  const pathname = usePathname();
  const active = [href, ...also].some((h) => pathname === h || pathname.startsWith(h + "/"));
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold transition-colors active:opacity-80",
        active
          ? "bg-brand-tint text-brand before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-brand"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
      <span>{label}</span>
    </Link>
  );
}
