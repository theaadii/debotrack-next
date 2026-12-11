"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { CalendarClock, Check, CheckCircle2, Circle, History, Info, StickyNote } from "lucide-react";
import { CardHead, DeleteActivity, isNote, isOpenFollowUp, Panel, type Entry } from "@/components/leads/lead-cards";
import { MORE_WRAP, MoreList } from "@/components/leads/more-list";
import { Select } from "@/components/ui/select";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import { toggleActivityFormAction } from "@/app/(app)/leads/actions";

/** Follow-ups are the tasks a person logged, notes the undated entries, system the entries the app wrote itself. */
const FILTERS = {
  all: { label: "All Activities", empty: "Nothing yet.", has: () => true },
  followups: { label: "Follow-ups", empty: "No follow-ups yet.", has: (a: Entry) => a.type === "user" && !!a.startsAt },
  notes: { label: "Notes", empty: "No notes yet.", has: isNote },
  system: { label: "System", empty: "No system activity yet.", has: (a: Entry) => a.type === "system" },
} as const;
type Filter = keyof typeof FILTERS;

/** How many entries show below the wide layout (and before the page's scripts run), and the fewest on it. */
const SHOWN = 5;
const MIN_SHOWN = 4;

/** `taskOpen`: a done task can't be reopened then (one open task at a time). */
function LogItem({ leadId, a, hidden, taskOpen, canLog, canDelete }: { leadId: number; a: Entry; hidden?: boolean; taskOpen: boolean; canLog: boolean; canDelete: boolean }) {
  const planned = a.type === "user" && !!a.startsAt;
  const Icon = a.type === "system" ? Info : planned ? CalendarClock : StickyNote;
  return (
    <li hidden={hidden} className="relative flex gap-3 pb-5 before:absolute before:bottom-0 before:left-4 before:top-9 before:w-px before:-translate-x-1/2 before:bg-border last:pb-0 last:before:hidden data-[last]:pb-0 data-[last]:before:hidden">
      <span className={cn("z-10 mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", a.type === "system" ? "bg-muted text-muted-foreground" : "bg-brand-tint text-brand")} aria-hidden>
        <Icon size={15} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className={cn("min-w-0 break-words text-base font-bold", a.done && planned && "line-through opacity-60")}>
            {a.title}
            {a.kind && a.kind !== a.title && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{a.kind}</span>}
            {isNote(a) && <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-brand-tint px-2 py-0.5 text-[11px] font-semibold text-brand"><Check size={11} aria-hidden /> Done</span>}
          </p>
          <p className="text-xs tabular-nums text-muted-foreground">{formatDateTime(a.createdAt)}{a.user ? ` · ${a.user}` : ""}</p>
        </div>
        {a.comment && <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-muted-foreground">{a.comment}</p>}
        {planned && (
          <p className={cn("mt-1 flex items-center gap-1 text-xs", !a.done && a.when === "overdue" ? "text-danger" : "text-muted-foreground")}>
            <CalendarClock size={13} aria-hidden /> Planned for {formatDate(a.startsAt)}{!a.done && a.when === "overdue" && " · Overdue"}{!a.done && a.when === "today" && " · Today"}
          </p>
        )}
        {planned && canLog && !(a.done && taskOpen) && (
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
}

/** The lead's timeline. The filter and the popup work on the entries already loaded: no refetch. */
export function ActivityLogCard({ leadId, entries, canLog, canDelete }: { leadId: number; entries: Entry[]; canLog: boolean; canDelete: boolean }) {
  const [filter, setFilter] = useState<Filter>("all");
  const list = useRef<HTMLOListElement>(null);
  const more = useRef<HTMLDivElement>(null);
  const shown = entries.filter(FILTERS[filter].has);
  const taskOpen = entries.some(isOpenFollowUp);
  // On the wide layout the log sits beside the side column: show as many entries as end where the Notes card does
  // (never fewer than MIN_SHOWN, and then Notes stretches down to match). Elsewhere, SHOWN entries.
  useLayoutEffect(() => {
    const fit = () => {
      const items = [...(list.current?.children ?? [])] as HTMLElement[];
      items.forEach((li) => (li.hidden = false));
      let n = SHOWN;
      const notes = document.getElementById("notes-body");
      if (notes && window.matchMedia("(min-width: 80rem)").matches) {
        // Both cards have the same padding, so their contents are compared.
        const end = notes.getBoundingClientRect().bottom + (notes.nextElementSibling?.getBoundingClientRect().height ?? 0);
        const ends = items.map((li) => li.getBoundingClientRect().bottom - parseFloat(getComputedStyle(li).paddingBottom));
        if (ends.every((e) => e <= end)) n = items.length;
        else {
          more.current?.removeAttribute("data-all");
          const button = more.current?.offsetHeight ?? 0;
          n = Math.max(MIN_SHOWN, ends.filter((e) => e <= end - button).length);
        }
      }
      items.forEach((li, i) => {
        li.hidden = i >= n;
        li.toggleAttribute("data-last", i === n - 1);
      });
      more.current?.toggleAttribute("data-all", items.length <= n);
    };
    fit();
    // The cards whose heights decide where the log starts and where Notes ends; none of them depends on the log.
    const watch = new ResizeObserver(fit);
    for (const id of ["student", "program-fees", "lead-progress", "next-follow-up", "notes-body"]) {
      const el = document.getElementById(id);
      if (el) watch.observe(el);
    }
    return () => watch.disconnect();
  }, [entries, filter]);
  const item = (a: Entry, hidden?: boolean) => <LogItem key={a.id} leadId={leadId} a={a} hidden={hidden} taskOpen={taskOpen} canLog={canLog} canDelete={canDelete} />;
  return (
    <Panel id="activity-log" className="flex flex-col md:col-span-2">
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
          <ol ref={list}>{shown.map((a, i) => item(a, i >= SHOWN))}</ol>
        )}
      </div>
      <div ref={more} data-all={shown.length <= SHOWN || undefined} className={MORE_WRAP}>
        <MoreList
          title="Activity Log"
          items={entries}
          text={(a) => `${a.title} ${a.comment ?? ""} ${a.user ?? ""} ${a.kind ?? ""}`}
          filters={[{ label: "Filter activity", all: FILTERS.all.label, options: Object.entries(FILTERS).filter(([k]) => k !== "all").map(([k, f]) => [k, f.label]), is: (a, v) => FILTERS[v as Filter].has(a) }]}
        >
          {(found) => <ol>{found.map((a) => item(a))}</ol>}
        </MoreList>
      </div>
    </Panel>
  );
}
