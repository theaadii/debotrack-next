import { Fragment } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { SlidersHorizontal } from "lucide-react";
import { Input } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { FilterForm, SortSelect } from "./filter-form";
import { PageSizeSelect } from "@/components/list/page-size-select";
import { filterQuery, withQuery } from "@/lib/list-params";
import { formatDate } from "@/lib/utils";

export type Chip = { label: string; href: string };

/** One labelled filter inside the panel. */
export function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block text-xs font-semibold text-muted-foreground">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

/**
 * The same filter strip on every list: a search box, a Filters panel (the section's own filters, applied with
 * "Show results", which also closes the panel), the sort dropdown beside it, removable chips for whatever is applied, and on the far right the
 * rows-per-page choice (when the list has pages) and an `end` slot (e.g. the Select button).
 */
export function FilterBar({
  basePath,
  hidden,
  search,
  sort,
  chips,
  children,
  extra,
  end,
  pageSize,
}: {
  basePath: string;
  hidden?: Record<string, string>;
  search: { value?: string; placeholder: string };
  sort: { value: string; options: { value: string; label: string }[] };
  chips: Chip[];
  children?: React.ReactNode;
  extra?: React.ReactNode;
  end?: React.ReactNode;
  pageSize?: number;
}) {
  // Navigation is client-side, so the uncontrolled fields would keep stale values after a chip is removed:
  // remount them whenever the applied search, sort or filters change. The panel then starts closed again.
  const applied = JSON.stringify([search.value ?? "", sort.value, chips.map((c) => c.label)]);
  const clearHref = basePath + (hidden?.view ? `?view=${hidden.view}` : "");
  return (
    <div className="border-b border-border p-3 md:p-4">
      <FilterForm action={basePath} role="search" className="space-y-3">
        <Fragment key={applied}>
        {/* First submit button = what Enter in the search box presses. */}
        <button type="submit" className="sr-only" tabIndex={-1}>Search</button>
        {hidden && Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <div className="flex flex-wrap items-center gap-2">
          <input id="filters-open" type="checkbox" className="peer sr-only" aria-label="Show filters" />
          <div className="min-w-40 flex-1 sm:max-w-sm">
            <label htmlFor="q" className="sr-only">Search</label>
            <Input id="q" name="q" type="search" placeholder={search.placeholder} defaultValue={search.value} />
          </div>
          <label htmlFor="filters-open" className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-border px-4 text-sm font-semibold hover:bg-muted peer-checked:border-brand peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand">
            <SlidersHorizontal size={15} aria-hidden /> Filters{chips.length > 0 && <span className="rounded-full bg-brand px-1.5 text-xs text-brand-foreground">{chips.length}</span>}
          </label>
          <div className="flex items-center gap-1.5">
            <label id="sort-label" htmlFor="sort" className="sr-only text-xs font-semibold text-muted-foreground sm:not-sr-only">Sort by</label>
            <SortSelect id="sort" name="sort" defaultValue={sort.value} searchable={false} className="w-44">
              {sort.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </SortSelect>
          </div>
          {extra}
          {(pageSize || end) && (
            <div className="ml-auto flex items-center gap-2">
              {pageSize && <PageSizeSelect value={pageSize} />}
              {end}
            </div>
          )}
          <div className="order-last hidden w-full rounded-xl border border-border bg-muted/30 p-3 peer-checked:block">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {children}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <Button type="submit">Show results</Button>
              {chips.length > 0 && <ClearFilters href={clearHref} />}
            </div>
          </div>
        </div>
        </Fragment>
      </FilterForm>
      {chips.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {chips.map((c) => (
            <Link key={c.label} href={c.href} className="inline-flex items-center gap-1 rounded-full bg-brand-tint px-3 py-1 text-xs font-semibold text-brand hover:opacity-80" aria-label={`Remove filter ${c.label}`}>
              {c.label} <X size={12} aria-hidden />
            </Link>
          ))}
          <ClearFilters href={clearHref} />
        </div>
      )}
    </div>
  );
}

function ClearFilters({ href }: { href: string }) {
  return (
    <Link href={href} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-danger/60 px-3 text-xs font-semibold text-danger hover:bg-danger/10">
      <X size={13} aria-hidden /> Clear all filters
    </Link>
  );
}

/** A date range as dd-mm-yyyy text for its chip: "01-03-2026 to 10-03-2026", or "from …" / "until …" when only one end is set. */
export function rangeText(from?: string, to?: string): string | undefined {
  if (from && to) return `${formatDate(from)} to ${formatDate(to)}`;
  return from ? `from ${formatDate(from)}` : to ? `until ${formatDate(to)}` : undefined;
}

/** Removable chips for the applied filters; each link drops just that filter (and goes back to page 1). */
export function buildChips(basePath: string, sp: Record<string, string | string[] | undefined>, defs: { key: string | string[]; label: string; value?: string }[]): Chip[] {
  const chips: Chip[] = [];
  for (const d of defs) {
    if (!d.value) continue;
    const params = filterQuery(sp);
    for (const k of [d.key].flat()) params.delete(k);
    params.delete("page");
    // A date filter is kept as yyyy-mm-dd in the URL but shown dd-mm-yyyy like every other date.
    const shown = /^\d{4}-\d{2}-\d{2}$/.test(d.value) ? formatDate(d.value) : d.value;
    chips.push({ label: `${d.label}: ${shown}`, href: withQuery(basePath, params) });
  }
  return chips;
}
