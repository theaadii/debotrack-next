"use client";

import { useTransition } from "react";
import { setPageSizeAction } from "@/app/page-size-actions";
import { Select } from "@/components/ui/field";
import { PAGE_SIZES } from "@/lib/list-params";

/** "25 / 50 / 100 per page", next to a list's search box. Changing it goes back to the first page. */
export function PageSizeSelect({ value }: { value: number }) {
  const [pending, start] = useTransition();
  return (
    <Select
      aria-label="Rows per page"
      searchable={false}
      className="w-36"
      value={String(value)}
      disabled={pending}
      onChange={(e) => {
        const size = Number(e.target.value);
        const url = new URL(window.location.href);
        const paged = url.searchParams.has("page");
        url.searchParams.delete("page");
        start(() => setPageSizeAction(size, paged ? url.pathname + url.search : undefined));
      }}
    >
      {PAGE_SIZES.map((n) => <option key={n} value={n}>{n} per page</option>)}
    </Select>
  );
}
