"use client";

import { Fragment } from "react";
import { useRouter } from "next/navigation";

/**
 * Pages stay mounted after you leave them, so an uncontrolled form would still show what was typed and never saved.
 * Whatever is inside starts again from the saved values on each new visit (Back / Forward keeps it).
 */
export function FreshOnVisit({ children }: { children: React.ReactNode }) {
  const { bfcacheId } = useRouter();
  return <Fragment key={bfcacheId}>{children}</Fragment>;
}
