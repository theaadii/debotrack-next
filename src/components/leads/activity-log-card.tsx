"use client";

import { useState } from "react";
import { CalendarClock, CheckCircle2, Circle, History, Info, StickyNote } from "lucide-react";
import { CardHead, DeleteActivity, Panel, type Entry } from "@/components/leads/lead-cards";
import { Select } from "@/components/ui/select";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import { toggleActivityFormAction } from "@/app/(app)/leads/actions";

/** Follow-ups are the dated entries a person logged, notes the undated ones, system the entries the app wrote itself. */
const FILTERS = {
  all: { label: "All Activities", empty: "Nothing yet.", has: () => true },
  followups: { label: "Follow-ups", empty: "No follow-ups yet.", has: (a: Entry) => a.type === "user" && !!a.startsAt },
  notes: { label: "Notes", empty: "No notes yet.", has: (a: Entry) => a.type === "user" && !a.startsAt },
  system: { label: "System", empty: "No system activity yet.", has: (a: Entry) => a.type === "system" },
} as const;
type Filter = keyof typeof FILTERS;

/** The lead's timeline. The filter works on the entries already loaded: no refetch. */
export function ActivityLogCard({ leadId, entries, canLog, canDelete }: { leadId: number; entries: Entry[]; canLog: boolean; canDelete: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const shown = entries.filter(FILTERS[filter].has);
  return (
    <Panel id="activity-log" area="log">
      <CardHead
        panel="activity-log"
        icon={History}
        title="Activity Log"
        sub="All interactions and updates for this lead"
        action={
          <Select aria-label="Filter activity" searchable={false} className="w-40" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            {Object.entries(FILTERS).map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
          </Select>
        }
      />
      <div aria-live="polite">
        {shown.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{FILTERS[filter].empty}</p>
        ) : (
          <ol>
            {shown.map((a) => {
              const planned = a.type === "user" && !!a.startsAt;
              const Icon = a.type === "system" ? Info : planned ? CalendarClock : StickyNote;
              return (
                <li key={a.id} className="relative flex gap-3 pb-5 before:absolute before:bottom-0 before:left-4 before:top-9 before:w-px before:-translate-x-1/2 before:bg-border last:pb-0 last:before:hidden">
                  <span className={cn("z-10 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", a.type === "system" ? "bg-muted text-muted-foreground" : "bg-brand-tint text-brand")} aria-hidden>
                    <Icon size={15} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className={cn("min-w-0 break-words text-sm font-semibold", a.done && planned && "line-through opacity-60")}>
                        {a.title}
                        {a.kind && a.kind !== a.title && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{a.kind}</span>}
                      </p>
                      <p className="text-xs tabular-nums text-muted-foreground">{formatDateTime(a.createdAt)}{a.user ? ` · ${a.user}` : ""}</p>
                    </div>
                    {a.comment && <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-muted-foreground">{a.comment}</p>}
                    {planned && (
                      <p className={cn("mt-1 flex items-center gap-1 text-xs", !a.done && a.when === "overdue" ? "text-danger" : "text-muted-foreground")}>
                        <CalendarClock size={13} aria-hidden /> Planned for {formatDate(a.startsAt)}{!a.done && a.when === "overdue" && " · Overdue"}{!a.done && a.when === "today" && " · Today"}
                      </p>
                    )}
                    {planned && canLog && (
                      <form action={toggleActivityFormAction.bind(null, a.id, leadId, !a.done)} className="mt-1">
                        <button type="submit" className="inline-flex items-center gap-1 rounded py-0.5 text-xs font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
                          {a.done ? <CheckCircle2 size={14} aria-hidden /> : <Circle size={14} aria-hidden />} {a.done ? "Done, mark as open" : "Mark as done"}
                        </button>
                      </form>
                    )}
                    {canDelete && a.type === "user" && <DeleteActivity leadId={leadId} id={a.id} what={planned ? `follow-up: ${a.title}` : `the note by ${a.user ?? "a former user"}`} />}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Panel>
  );
}
