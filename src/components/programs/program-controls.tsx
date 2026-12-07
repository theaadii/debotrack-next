"use client";

import { useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { safely } from "@/lib/form-action";
import { cn } from "@/lib/utils";
import { Select } from "@/components/ui/select";
import { isProgramStatus, PROGRAM_STATUSES, PROGRAM_STATUS_LABEL, type ProgramStatus } from "@/lib/program-status";

/** The page's filter: which programs (with their batches) are listed. "all" shows every one. */
export function ProgramStatusFilter({ value }: { value: "all" | ProgramStatus }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <Select
      searchable={false}
      aria-label="Show programs"
      value={value}
      onChange={(e) => router.replace(e.target.value === "all" ? pathname : `${pathname}?status=${e.target.value}`, { scroll: false })}
      className="h-10 w-32"
    >
      <option value="all">All</option>
      {PROGRAM_STATUSES.map((s) => <option key={s} value={s}>{PROGRAM_STATUS_LABEL[s]}</option>)}
    </Select>
  );
}

const tone: Record<ProgramStatus, string> = {
  active: "border-brand bg-brand text-brand-foreground",
  completed: "border-foreground bg-foreground text-background",
  inactive: "border-dashed border-border bg-muted text-muted-foreground",
};

/** The status pill on a program's card: change it and it saves straight away. */
export function ProgramStatusSelect({ id, name, status, save }: { id: number; name: string; status: ProgramStatus; save: (id: number, status: unknown) => Promise<{ ok: boolean; error?: string }> }) {
  const [value, setValue] = useState(status);
  const [seen, setSeen] = useState(status);
  // A fresh value from the server (after a refresh) wins over the local one.
  if (seen !== status) {
    setSeen(status);
    setValue(status);
  }
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Select
      unstyled
      searchable={false}
      aria-label={`Status of ${name}`}
      value={value}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value;
        if (!isProgramStatus(next)) return;
        const previous = value;
        setValue(next);
        start(async () => {
          const res = await safely(() => save(id, next));
          if (!res.ok) {
            setValue(previous);
            toast.error(res.error ?? "Could not change the status.");
          } else {
            toast.success(`Program is now ${PROGRAM_STATUS_LABEL[next].toLowerCase()}.`);
            router.refresh();
          }
        });
      }}
      className={cn("h-8 min-w-0 max-w-full cursor-pointer whitespace-nowrap rounded-full border py-0 pl-3 pr-2 text-xs font-semibold disabled:cursor-progress disabled:opacity-60", tone[value])}
    >
      {PROGRAM_STATUSES.map((s) => <option key={s} value={s}>{PROGRAM_STATUS_LABEL[s]}</option>)}
    </Select>
  );
}
