import type { LucideIcon } from "lucide-react";
import { CalendarClock, CalendarPlus, CalendarSync, Check, NotebookPen, Pencil, Plus, Route, StickyNote, Trash2, X } from "lucide-react";
import { ActivityForm, type ActivityInitial } from "@/components/leads/activity-form";
import { RescheduleForm } from "@/components/leads/reschedule-form";
import { StageBadge } from "@/components/stage-badge";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, CardTitle } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { cn, formatDate, istDayOf } from "@/lib/utils";
import type { getLeadActivities } from "@/server/leads";
import { addActivityAction, deleteActivityFormAction, rescheduleActivityAction, toggleActivityFormAction, updateActivityAction } from "@/app/(app)/leads/actions";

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

/** "Edit" for one follow-up or note: the same form as adding, filled in, in its own popup. `types`: the kinds to choose from (a note keeps its own). */
function EditActivity({ leadId, id, what, types, titles, initial, saved }: { leadId: number; id: number; what: string; types: Kind[]; titles?: string[]; initial: ActivityInitial; saved: string }) {
  return (
    <Sheet label={<><Pencil size={13} aria-hidden /> Edit</>} labelText={`Edit: ${what}`} title={initial.startsAt ? "Edit follow-up" : "Edit note"} position="center" variant="ghost" size="sm">
      <ActivityForm action={updateActivityAction.bind(null, leadId, id)} types={types} titles={titles} initial={initial} saved={saved} submit="Save changes" />
    </Sheet>
  );
}
/** "Delete" for one note or follow-up, behind an "Are you sure?". Shown only to people with "Delete notes and follow-ups". */
export function DeleteActivity({ leadId, id, what }: { leadId: number; id: number; what: string }) {
  return (
    <form action={deleteActivityFormAction.bind(null, id, leadId)}>
      <ConfirmButton message={`Delete ${what}? This can't be undone.`} variant="ghost" size="sm" className="text-danger" aria-label={`Delete ${what}`}><Trash2 size={13} aria-hidden /> Delete</ConfirmButton>
    </form>
  );
}
/** "Reschedule" for one open follow-up: moves it to another day (the same entry, no new one). */
function RescheduleActivity({ leadId, a, ghost }: { leadId: number; a: Entry; ghost?: boolean }) {
  return (
    <Sheet label={<><CalendarSync size={ghost ? 13 : 15} aria-hidden /> Reschedule</>} labelText={`Reschedule: ${a.title}`} title="Reschedule follow-up" position="center" variant={ghost ? "ghost" : "secondary"} size="sm">
      <RescheduleForm action={rescheduleActivityAction.bind(null, leadId, a.id)} current={istDayOf(a.startsAt!)} />
    </Sheet>
  );
}
const followUpInitial = (a: Entry): ActivityInitial => ({ typeId: a.typeId, startsAt: a.startsAt ? istDayOf(a.startsAt) : "", title: a.title, comment: a.comment ?? "" });

/** The earliest open dated activity (overdue ones first), then the others planned after it. `open` is sorted, earliest first. */
export function FollowUpCard({ leadId, open, kinds, titles, canLog, canDelete }: { leadId: number; open: Entry[]; kinds: Kind[]; titles: string[]; canLog: boolean; canDelete: boolean }) {
  const [next, ...later] = open;
  const canPlan = canLog && kinds.length > 0;
  const schedule =
    canPlan && (
      <Sheet
        label={<><CalendarPlus size={15} aria-hidden /> Schedule Follow-up</>}
        title="Schedule follow-up"
        position="center"
        variant="primary"
        triggerClassName="w-full"
      >
        <ActivityForm action={addActivityAction.bind(null, leadId)} types={kinds} titles={titles} saved="Follow-up scheduled" />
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
          {(canLog || canPlan || canDelete) && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {canLog && <MarkDone id={next.id} leadId={leadId} what={next.title} />}
              {canPlan && <EditActivity leadId={leadId} id={next.id} what={next.title} types={kinds} titles={titles} initial={followUpInitial(next)} saved="Follow-up updated" />}
              {canLog && <RescheduleActivity leadId={leadId} a={next} />}
              {canDelete && <DeleteActivity leadId={leadId} id={next.id} what={`follow-up: ${next.title}`} />}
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
                    {(canLog || canDelete) && (
                      <span className="flex shrink-0 items-center gap-1">
                        {canLog && <RescheduleActivity leadId={leadId} a={a} ghost />}
                        {canLog && canPlan && <EditActivity leadId={leadId} id={a.id} what={a.title} types={kinds} titles={titles} initial={followUpInitial(a)} saved="Follow-up updated" />}
                        {canLog && <MarkDone id={a.id} leadId={leadId} what={a.title} compact />}
                        {canDelete && <DeleteActivity leadId={leadId} id={a.id} what={`follow-up: ${a.title}`} />}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {later.length > 3 && <a href="#activity-log" className="mt-1 inline-block text-xs font-semibold text-brand hover:underline">+{later.length - 3} more in the Activity Log</a>}
            </div>
          )}
        </>
      ) : (
        schedule
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- notes

/** Notes are the entries of a kind without a date (a person's, with no day planned): the dated kinds are follow-ups. */
export const isNote = (a: Entry) => a.type === "user" && !a.startsAt;
export const isOpenFollowUp = (a: Entry) => a.type === "user" && !!a.startsAt && !a.done;

const SHOWN_NOTES = 5;

export function NotesCard({ leadId, notes, kinds, canLog, canDelete }: { leadId: number; notes: Entry[]; kinds: Kind[]; canLog: boolean; canDelete: boolean }) {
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
                {(canLog || canDelete) && (
                  <div className="mt-1 flex items-center gap-1">
                    {canLog && <EditActivity leadId={leadId} id={n.id} what={`note by ${n.user ?? "a former user"}`} types={[{ id: n.typeId ?? 0, name: n.kind ?? "Note", hasDate: false }]} initial={followUpInitial(n)} saved="Note updated" />}
                    {canDelete && <DeleteActivity leadId={leadId} id={n.id} what={`the note by ${n.user ?? "a former user"}`} />}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {notes.length > SHOWN_NOTES && <a href="#activity-log" className="mt-3 inline-block text-xs font-semibold text-brand hover:underline">All {notes.length} notes are in the Activity Log</a>}
        </>
      )}
    </Panel>
  );
}
