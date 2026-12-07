"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, Td, Th } from "@/components/ui/page";
import { confirmDialog } from "@/components/ui/confirm";
import { safely } from "@/lib/form-action";
import { MAX_BULK, type BulkResult } from "@/lib/list-params";
import { nextYear } from "@/lib/year-rollover";
import { niceName, yearLabel } from "@/lib/utils";

type Row = { id: number; name: string; year: number | null; college: string | null };

/** The students waiting for this year's update: tick them, then move them up a year or keep their year as it is. */
export function YearUpdateList({ rows, apply }: { rows: Row[]; apply: (mode: "up" | "keep", ids: number[]) => Promise<BulkResult> }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<number>>(() => new Set());
  const [pending, start] = useTransition();
  const all = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const ids = rows.filter((r) => picked.has(r.id)).map((r) => r.id);
  const toggle = (id: number) => setPicked((cur) => { const n = new Set(cur); if (!n.delete(id)) n.add(id); return n; });

  const run = async (mode: "up" | "keep") => {
    const n = `${ids.length} student${ids.length === 1 ? "" : "s"}`;
    const ok = await confirmDialog(
      mode === "up"
        ? { title: `Move ${n} up a year?`, message: "Each moves to the next year (1st→2nd, 2nd→3rd, 3rd→4th). 4th and 5th year become Graduate. Graduates stay students.", confirmLabel: "Move up" }
        : { title: `Keep the year for ${n}?`, message: "Their year of study stays as it is, and they won't be asked about again this year.", confirmLabel: "Keep year" },
    );
    if (!ok) return;
    start(async () => {
      let done = 0;
      for (let i = 0; i < ids.length; i += MAX_BULK) {
        const res = await safely(() => apply(mode, ids.slice(i, i + MAX_BULK)));
        if (!res.ok) {
          toast.error(res.error ?? "Could not update.");
          break;
        }
        done += res.count ?? 0;
      }
      if (done > 0) toast.success(mode === "up" ? `${done} student${done === 1 ? "" : "s"} moved up a year.` : `${done} student${done === 1 ? "" : "s"} kept as they are.`);
      setPicked(new Set());
      router.refresh();
    });
  };

  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-3 md:p-4">
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => setPicked(new Set(rows.map((r) => r.id)))} disabled={all || pending}>Select all</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setPicked(new Set())} disabled={picked.size === 0 || pending}>Deselect all</Button>
          <span className="text-sm text-muted-foreground" aria-live="polite">{ids.length} of {rows.length} selected</span>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" onClick={() => run("keep")} disabled={ids.length === 0 || pending}>Keep year</Button>
          <Button type="button" onClick={() => run("up")} disabled={ids.length === 0 || pending}>{pending ? "Updating…" : "Move up a year"}</Button>
        </div>
      </div>
      <div className="px-1 pb-3 md:px-2">
        <Table>
          <thead>
            <tr>
              <Th className="w-10"><input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={all} onChange={() => setPicked(all ? new Set() : new Set(rows.map((r) => r.id)))} aria-label="Select all students" /></Th>
              <Th>Student</Th><Th>College</Th><Th>Now</Th><Th>After update</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-muted/50">
                <Td><input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={picked.has(r.id)} onChange={() => toggle(r.id)} aria-label={`Select ${r.name}`} /></Td>
                <Td className="font-semibold">{niceName(r.name)}</Td>
                <Td>{r.college ?? <span className="text-muted-foreground">N/A</span>}</Td>
                <Td>{yearLabel(r.year)}</Td>
                <Td className="font-medium text-brand">{yearLabel(nextYear(r.year!))}</Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
    </Card>
  );
}
