"use client";

import { useState } from "react";
import { Input } from "@/components/ui/field";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";

export type ListFilter<T> = { label: string; all: string; options: [value: string, label: string][]; is: (item: T, value: string) => boolean };

/**
 * Around MoreList: with `data-all` set (everything already shows) only the button hides. The popup stays mounted and visible, so
 * deleting the entry that brought the list down to its cap doesn't take the popup away from under the person.
 */
export const MORE_WRAP = "mt-auto pt-3 data-[all]:pt-0 data-[all]:[&>button]:hidden";

/** "View more" under a capped list: a popup with every entry, a search box and the list's filters. */
export function MoreList<T>({ title, items, text, filters, children }: { title: string; items: T[]; /** What the search looks in. */ text: (item: T) => string; filters: ListFilter<T>[]; children: (shown: T[]) => React.ReactNode }) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const term = search.trim().toLowerCase();
  // A picked value that is no longer offered (its last entry was deleted or retitled) counts as nothing picked.
  const values = filters.map((f, n) => (f.options.some(([v]) => v === picked[n]) ? picked[n]! : ""));
  const shown = items.filter((i) => (!term || text(i).toLowerCase().includes(term)) && filters.every((f, n) => !values[n] || f.is(i, values[n]!)));
  return (
    <Sheet label="View more" labelText={`View more: ${title}`} title={title} position="center" wide variant="secondary" size="sm" triggerClassName="w-full" onClosed={() => { setSearch(""); setPicked([]); }}>
      <div className="flex flex-wrap gap-2">
        <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search…" aria-label={`Search ${title}`} className="min-w-48 flex-1" />
        {filters.map((f, n) => (
          <Select key={f.label} aria-label={f.label} className="w-48" value={values[n]} onChange={(e) => setPicked((cur) => { const next = [...cur]; next[n] = e.target.value; return next; })}>
            <option value="">{f.all}</option>
            {f.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        ))}
      </div>
      {/* A set height, so the popup doesn't jump as the list narrows. */}
      <div aria-live="polite" className="mt-4 min-h-[50vh]">
        {shown.length ? children(shown) : <p className="py-6 text-center text-sm text-muted-foreground">Nothing matches.</p>}
      </div>
    </Sheet>
  );
}
