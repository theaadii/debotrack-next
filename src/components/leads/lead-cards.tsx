import type { LucideIcon } from "lucide-react";
import { CalendarClock, CalendarPlus, Check, CheckCircle2, Circle, History, Info, NotebookPen, Plus, Route, StickyNote, X } from "lucide-react";
import { ActivityForm } from "@/components/leads/activity-form";
import { StageBadge } from "@/components/stage-badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { cn, formatDate, formatDateTime } from "@/lib/utils";
import type { getLeadActivities } from "@/server/leads";
import { addActivityAction, toggleActivityFormAction } from "@/app/(app)/leads/actions";

export type Entry = Awaited<ReturnType<typeof getLeadActivities>>[number];
type Kind = { id: number; name: string; hasDate: boolean };
type Stage = { id: number; name: string; kind: "open" | "won" | "lost" };

/** A card of the lead page: a labelled region, so the headings below it are reachable by landmark. */
export function Panel({ id, area, className, children }: { id: string; area: string; className?: string; children: React.ReactNode }) {
  return (
    <Card id={id} role="region" aria-labelledby={`${id}-title`} data-area={area} className={cn("min-w-0 scroll-mt-4", className)}>
      {children}
    </Card>
  );
}

/** Icon tile, title and a line under it; `action` sits at the right. Every card starts the same way. */
export function CardHead({ panel, icon: Icon, title, sub, action }: { panel: string; icon: LucideIcon; title: string; sub: string; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-start gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-tint text-brand" aria-hidden>
        <Icon size={18} />
      </span>
      <div className="min-w-0 flex-1">
        <CardTitle id={`${panel}-title`} className="leading-tight">{title}</CardTitle>
        <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- lead progress

/** The pipeline's open stages in order, then where it ended: Won, or Lost for a lost lead. */
export function ProgressCard({ stages, current }: { stages: Stage[]; current: Stage }) {
  const end = current.kind === "open" ? stages.find((s) => s.kind === "won") : current;
  const steps = [...stages.filter((s) => s.kind === "open"), ...(end ? [end] : [])];
  const at = steps.findIndex((s) => s.id === current.id);
  const lost = current.kind === "lost";
  return (
    <Panel id="lead-progress" area="progress">
      <CardHead panel="lead-progress" icon={Route} title="Lead Progress" sub="Where this lead is in the pipeline" action={<StageBadge name={current.name} kind={current.kind} />} />
      <ol className="flex pt-1">
        {steps.map((s, i) => {
          const state = i < at ? "done" : i === at ? "current" : "todo";
          return (
            <li key={s.id} aria-current={state === "current" ? "step" : undefined} className="relative flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
              {i > 0 && <span aria-hidden className={cn("absolute right-1/2 top-3 h-0.5 w-full -translate-y-1/2", i <= at ? "bg-brand" : "bg-border")} />}
              <span
                aria-hidden
                className={cn(
                  "relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2",
                  state === "todo" && "border-border bg-card",
                  state === "done" && "border-brand bg-brand text-brand-foreground",
                  state === "current" && (lost ? "border-danger bg-danger text-white dark:text-[#0a0a0a]" : current.kind === "won" ? "border-brand bg-brand text-brand-foreground" : "border-brand bg-card ring-4 ring-brand-tint"),
                )}
              >
                {state === "done" || (state === "current" && current.kind === "won") ? <Check size={14} strokeWidth={3} /> : state === "current" && lost ? <X size={14} strokeWidth={3} /> : state === "current" ? <span className="h-2 w-2 rounded-full bg-brand" /> : null}
              </span>
              <span className={cn("max-w-full break-words px-1 text-xs", state === "current" ? "font-semibold text-foreground" : state === "done" ? "text-foreground" : "text-muted-foreground")}>
                <span className="sr-only">{state === "done" ? "Completed: " : state === "current" ? "Current stage: " : "Not reached: "}</span>
                {s.name}
              </span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

// ---------------------------------------------------------------- next follow-up

const WHEN = { overdue: "Overdue", today: "Today", upcoming: "Upcoming" } as const;
const whenTone = (w: Entry["when"]) => (w === "overdue" ? "text-danger" : w === "today" ? "text-brand" : "text-muted-foreground");

/** "Mark done" for one follow-up: a plain form, so it works before the page has loaded its scripts. */
function MarkDone({ id, leadId, what, compact }: { id: number; leadId: number; what: string; compact?: boolean }) {
  const action = toggleActivityFormAction.bind(null, id, leadId, true);
  return (
    <form action={action}>
      {compact ? (
        <button type="submit" className="inline-flex shrink-0 items-center gap-1 rounded py-1 text-xs font-semibold text-brand transition-transform duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand active:scale-[0.97]">
          <Check size={14} aria-hidden /> Mark done<span className="sr-only">: {what}</span>
        </button>
      ) : (
        <Button type="submit" size="sm"><Check size={14} aria-hidden /> Mark done<span className="sr-only">: {what}</span></Button>
      )}
    </form>
  );
}

/** The earliest open dated activity (overdue ones first), then the others planned after it. `open` is sorted, earliest first. */
export function FollowUpCard({ leadId, open, kinds, canLog }: { leadId: number; open: Entry[]; kinds: Kind[]; canLog: boolean }) {
  const [next, ...later] = open;
  const canPlan = canLog && kinds.length > 0;
  const schedule = (full: boolean) =>
    canPlan && (
      <Sheet
        label={<><CalendarPlus size={15} aria-hidden /> Schedule Follow-up</>}
        title="Schedule follow-up"
        position="center"
        variant={full ? "primary" : "secondary"}
        size={full ? "md" : "sm"}
        triggerClassName={full ? "w-full" : undefined}
      >
        <ActivityForm action={addActivityAction.bind(null, leadId)} types={kinds} saved="Follow-up scheduled" />
      </Sheet>
    );
  const when = next?.when ?? "upcoming";
  return (
    <Panel id="next-follow-up" area="followup">
      <CardHead
        panel="next-follow-up"
        icon={CalendarClock}
        title="Next Follow-up"
        sub={next ? "The earliest one still open" : canPlan ? "Schedule a follow-up to keep the lead warm." : "No follow-up is planned."}
        action={
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", next ? (when === "overdue" ? "bg-danger/10 text-danger" : when === "today" ? "bg-brand-tint text-brand" : "bg-muted text-muted-foreground") : "bg-muted text-muted-foreground")}>
            {next ? WHEN[when] : "Not scheduled"}
          </span>
        }
      />
      {next ? (
        <>
          <p className="text-lg font-bold leading-tight tabular-nums">{formatDate(next.startsAt)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="min-w-0 break-words font-semibold">{next.title}</span>
            {next.kind && next.kind !== next.title && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{next.kind}</span>}
          </p>
          {next.comment && <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words text-sm text-muted-foreground" title={next.comment}>{next.comment}</p>}
          {(canLog || canPlan) && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {canLog && <MarkDone id={next.id} leadId={leadId} what={next.title} />}
              {schedule(false)}
            </div>
          )}
          {later.length > 0 && (
            <div className="mt-4 border-t border-border pt-3">
              <h3 className="text-xs font-semibold text-muted-foreground">Also planned</h3>
              <ul className="divide-y divide-border">
                {later.slice(0, 3).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <p className="min-w-0 flex-1 truncate" title={a.title}>
                      <span className={cn("font-semibold tabular-nums", whenTone(a.when))}>{formatDate(a.startsAt)}{a.when === "overdue" && " · Overdue"}{a.when === "today" && " · Today"}</span>
                      <span className="text-muted-foreground"> · {a.title}</span>
                    </p>
                    {canLog && <MarkDone id={a.id} leadId={leadId} what={a.title} compact />}
                  </li>
                ))}
              </ul>
              {later.length > 3 && <a href="#activity-log" className="mt-1 inline-block text-xs font-semibold text-brand hover:underline">+{later.length - 3} more in the Activity Log</a>}
            </div>
          )}
        </>
      ) : (
        schedule(true)
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- notes

/** Notes are the entries of a kind without a date (a person's, with no day planned): the dated kinds are follow-ups. */
export const isNote = (a: Entry) => a.type === "user" && !a.startsAt;
export const isOpenFollowUp = (a: Entry) => a.type === "user" && !!a.startsAt && !a.done;

const SHOWN_NOTES = 5;

export function NotesCard({ leadId, notes, kinds, canLog }: { leadId: number; notes: Entry[]; kinds: Kind[]; canLog: boolean }) {
  const canAdd = canLog && kinds.length > 0;
  return (
    <Panel id="notes" area="notes">
      <CardHead
        panel="notes"
        icon={NotebookPen}
        title="Notes"
        sub="Key information about this lead"
        action={
          canAdd && (
            <Sheet label={<><Plus size={14} aria-hidden /> Add Note</>} title="Add note" position="center" variant="secondary" size="sm">
              <ActivityForm action={addActivityAction.bind(null, leadId)} types={kinds} saved="Note saved" />
            </Sheet>
          )
        }
      />
      {notes.length === 0 ? (
        <div className="flex flex-col items-center gap-1 px-2 py-6 text-center">
          <StickyNote size={28} className="mb-1 text-muted-foreground" aria-hidden />
          <p className="text-sm font-semibold">No notes yet.</p>
          {canAdd && <p className="max-w-xs text-sm text-muted-foreground">Add a note to capture key information about this lead.</p>}
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {notes.slice(0, SHOWN_NOTES).map((n) => (
              <li key={n.id} className="py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <p className="min-w-0 truncate text-sm font-semibold" title={n.user ?? undefined}>{n.user ?? "Former user"}</p>
                  <p className="text-xs tabular-nums text-muted-foreground">{formatDate(n.createdAt)}</p>
                </div>
                <p className="mt-0.5 line-clamp-4 whitespace-pre-wrap break-words text-sm text-muted-foreground" title={n.comment ?? undefined}>{n.comment}</p>
              </li>
            ))}
          </ul>
          {notes.length > SHOWN_NOTES && <a href="#activity-log" className="mt-3 inline-block text-xs font-semibold text-brand hover:underline">All {notes.length} notes are in the Activity Log</a>}
        </>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- activity log

export function ActivityLogCard({ leadId, entries, canLog }: { leadId: number; entries: Entry[]; canLog: boolean }) {
  return (
    <Panel id="activity-log" area="log">
      <CardHead panel="activity-log" icon={History} title="Activity Log" sub="All interactions and updates for this lead" />
      {entries.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Nothing yet.</p>
      ) : (
        <ol>
          {entries.map((a) => {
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
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}
