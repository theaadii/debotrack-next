"use client";

import Link from "next/link";
import { Fragment, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { keepValues } from "@/components/form-chrome";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/field";
import { useFormAction } from "@/lib/form-action";
import type { ImportState } from "@/lib/import-state";
import { useCloseSheet } from "@/components/ui/sheet";
import { STUDY_YEARS } from "@/lib/year";
import { canPick } from "@/lib/owner";
import { yearLabel } from "@/lib/utils";

type Opt = { id: number; name: string };
type ProgramOpt = { id: number; name: string; batches: Opt[] };

// Keep in step with src/server/spreadsheet.ts and the 4.5 MB request limit on Vercel.
const MAX_BYTES = 4 * 1024 * 1024;

/** A drop zone that shows what was chosen and refuses the obvious mistakes (wrong type, too large) before uploading. */
function FilePicker({ onValid }: { onValid: (ok: boolean, name?: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [over, setOver] = useState(false);

  const take = (f: File | null) => {
    setFile(f);
    let p: string | null = null;
    if (f) {
      if (!/\.(csv|xlsx|txt)$/i.test(f.name)) p = "Only .csv and .xlsx files can be imported.";
      else if (f.size === 0) p = "That file is empty.";
      else if (f.size > MAX_BYTES) p = "That file is larger than 4 MB. Split it into smaller files.";
    }
    setProblem(p);
    onValid(!!f && !p, f?.name);
  };

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const f = e.dataTransfer.files[0] ?? null;
          if (f && input.current) {
            const dt = new DataTransfer();
            dt.items.add(f);
            input.current.files = dt.files;
          }
          take(f);
        }}
        className={`flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors ${over ? "border-brand bg-brand-tint" : problem ? "border-danger" : "border-border"}`}
      >
        <input ref={input} id="file" name="file" type="file" accept=".csv,.xlsx,.txt" className="sr-only" aria-describedby="file-status" onChange={(e) => take(e.target.files?.[0] ?? null)} />
        <label htmlFor="file" className="cursor-pointer rounded-full bg-brand px-4 py-2 text-sm font-semibold text-brand-foreground hover:opacity-90">
          {file ? "Choose a different file" : "Choose a file"}
        </label>
        <p className="text-xs text-muted-foreground">or drop it here</p>
        <p id="file-status" aria-live="polite" className={`text-sm ${problem ? "font-medium text-danger" : ""}`}>
          {problem ?? (file ? `${file.name} · ${file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1048576).toFixed(1)} MB`}` : "No file chosen")}
        </p>
      </div>
    </div>
  );
}

function Failures({ failed }: { failed: { row: number; reason: string }[] }) {
  if (failed.length === 0) return null;
  return (
    <details className="mt-3 rounded-lg border border-border p-3 text-sm" open={failed.length <= 8}>
      <summary className="cursor-pointer font-semibold">{failed.length} row{failed.length === 1 ? " was" : "s were"} skipped, and why</summary>
      <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto text-muted-foreground">
        {failed.slice(0, 100).map((f) => (
          <li key={f.row}>
            Row {f.row}: {f.reason}
          </li>
        ))}
        {failed.length > 100 && <li>…and {failed.length - 100} more.</li>}
      </ul>
    </details>
  );
}

/** Every counsellor by name (you are preselected), or share the rows between counsellors. */
function AssignSelect({ counsellors, meId }: { counsellors: Opt[]; meId?: number }) {
  // Only Administrators and Counsellors are listed: anyone else importing leaves rows unassigned unless they pick someone.
  const meOk = canPick(counsellors, meId);
  return (
    <Select id="assign" name="assign" defaultValue={meOk ? String(meId) : "me"}>
      {!meOk && <option value="me">Leave unassigned</option>}
      {counsellors.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      <option value="round_robin">Share equally between counsellors</option>
      <option value="round_robin_all">Share equally among all administrators and counsellors</option>
    </Select>
  );
}

/** "Same for every row" program; its batches (optional) are offered only once a program is chosen. */
function ProgramPick({ programs }: { programs: ProgramOpt[] }) {
  const [program, setProgram] = useState("");
  const batches = programs.find((p) => String(p.id) === program)?.batches ?? [];
  return (
    <>
      <Field label="Program" htmlFor="all_program_id">
        <Select id="all_program_id" name="all_program_id" value={program} onChange={(e) => setProgram(e.target.value)}>
          <option value="">Use the file&apos;s column</option>
          {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </Field>
      {program && (
        <Field label="Batch" htmlFor="all_batch_id" hint="Optional.">
          <Select key={program} id="all_batch_id" name="all_batch_id" defaultValue="">
            <option value="">Use the file&apos;s column</option>
            {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </Select>
        </Field>
      )}
    </>
  );
}

/** Starts clean on each visit (see ActionForm). */
export function ImportForm(props: React.ComponentProps<typeof ImportFormBody>) {
  const { bfcacheId } = useRouter();
  return <ImportFormBody key={bfcacheId} {...props} />;
}

function ImportFormBody({
  action,
  mode,
  sources,
  counsellors,
  colleges,
  canAssign,
  meId,
  branches,
  programs,
}: {
  action: (state: ImportState, form: FormData) => Promise<ImportState>;
  mode: "leads" | "learners" | "connections" | "colleges";
  sources: Opt[];
  counsellors: Opt[];
  colleges: Opt[];
  canAssign: boolean;
  meId?: number;
  /** Branch / Stream list for "same for every row" (leads and learners). */
  branches?: string[];
  /** Programs with their batches for "same for every row" (leads import only). */
  programs?: ProgramOpt[];
}) {
  // In the import popup (Leads / Learners) the result offers Close instead of a link back to the list behind it.
  const closeSheet = useCloseSheet();
  const [state, formAction, pending] = useFormAction<ImportState>(action);
  const [hasFile, setHasFile] = useState(false);
  // Every learner an import adds is tagged with this CSV's title (prefilled from the file name) and code.
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [autoTitle, setAutoTitle] = useState("");
  // Start the picker afresh after every import, so the same file isn't sent twice by accident.
  const [seen, setSeen] = useState(state);
  const [round, setRound] = useState(0);
  // After an import with nothing skipped the choices below start again too: the next file may be another college's.
  // With skipped rows they stay, for the corrected file.
  const [finished, setFinished] = useState(0);
  if (seen !== state) {
    setSeen(state);
    // A refused form (no result: say, the code is taken) keeps its file and values, so it can be fixed and sent again.
    const done = state.result ?? state.added;
    if (done) {
      setHasFile(false);
      setRound((n) => n + 1);
      if (done.failed.length === 0) {
        setFinished((n) => n + 1);
        setTitle("");
        setCode("");
        setAutoTitle("");
      } else setAutoTitle("\n"); // rows were skipped: the corrected file carries on this CSV, so keep its title whatever the file is called
    }
  }
  const learners = mode === "learners";
  const tagged = mode === "leads" || learners;
  const onFile = (ok: boolean, name?: string) => {
    setHasFile(ok);
    if (!ok || !name) return;
    const t = name.replace(/\.[^.]+$/, "");
    // The title follows the file name until it has been edited by hand.
    setTitle((cur) => (cur === "" || cur === autoTitle ? t : cur));
    setAutoTitle(t);
  };
  const ready = hasFile && (!tagged || (!!title.trim() && !!code.trim()));
  const r = state.result;

  return (
    <div className={closeSheet ? "space-y-4" : "max-w-3xl space-y-4"}>
      <Card>
        <CardTitle className="mb-1">1. Get the template</CardTitle>
        <p className="mb-3 text-sm text-muted-foreground">
          {mode === "connections"
            ? "Columns: Name, Designation, Phone, Email, School / College, Notes. The School / College must already be in the college list."
            : mode === "colleges"
            ? "Columns: Name, City. Names already in the list are skipped."
            : "Required: Learner Name, and a Phone or an Email (at least one). Everything else is optional and saved as empty when missing. Type is Student unless it says Working professional; a student's School / College must be in the college list, a professional's company is any text. Your own file works too: columns are matched by their titles, in any order."}
        </p>
        <div className="flex gap-2">
          <a href={`/api/template?for=${mode}&format=csv`} className="rounded-full border border-foreground px-4 py-2 text-sm font-semibold hover:bg-brand-tint">Download CSV template</a>
          <a href={`/api/template?for=${mode}&format=xlsx`} className="rounded-full border border-foreground px-4 py-2 text-sm font-semibold hover:bg-brand-tint">Excel template</a>
        </div>
      </Card>

      <form action={formAction} onSubmit={keepValues(formAction)} className="space-y-4">
        {learners && <input type="hidden" name="learners_only" value="1" />}
        <Card>
          <CardTitle className="mb-3">2. Upload your file</CardTitle>
          <p className="mb-2 text-sm text-muted-foreground">CSV or Excel, up to 4 MB and 10,000 rows.</p>
          <FilePicker key={round} onValid={onFile} />
          {tagged && (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <Field label="CSV title" htmlFor="csv_title" required hint="Filled from the file name. Change it if you like.">
                <Input id="csv_title" name="csv_title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required autoComplete="off" />
              </Field>
              <Field label="CSV code" htmlFor="csv_code" required hint="A short code for this CSV, used once. It is shown against every learner this import adds.">
                <Input id="csv_code" name="csv_code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={40} required autoComplete="off" />
              </Field>
            </div>
          )}
        </Card>

        <Fragment key={finished}>
        {tagged && (
          <Card>
            <CardTitle className="mb-1">3. Same for every row <span className="text-xs font-normal text-muted-foreground">(optional)</span></CardTitle>
            <p className="mb-3 text-sm text-muted-foreground">
              Got a list that is all one college, branch, year{mode === "leads" ? " or program" : ""}? Choose it here and that column is skipped in the file: every row gets this value instead.
            </p>
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="College" htmlFor="all_college_id">
                <Select id="all_college_id" name="all_college_id" defaultValue="">
                  <option value="">Use the file&apos;s column</option>
                  {colleges.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <Field label="Branch / Stream" htmlFor="all_branch">
                <Select id="all_branch" name="all_branch" defaultValue="">
                  <option value="">Use the file&apos;s column</option>
                  {(branches ?? []).map((b) => <option key={b} value={b}>{b}</option>)}
                </Select>
              </Field>
              <Field label="Year" htmlFor="all_year">
                <Select id="all_year" name="all_year" defaultValue="">
                  <option value="">Use the file&apos;s column</option>
                  {STUDY_YEARS.map((y) => <option key={y} value={y}>{yearLabel(y)}</option>)}
                </Select>
              </Field>
              {mode === "leads" && programs && programs.length > 0 && <ProgramPick programs={programs} />}
            </div>
          </Card>
        )}

        {mode === "leads" && (
          <Card>
            <CardTitle className="mb-3">4. Who gets them?</CardTitle>
            <div className="grid gap-4 md:grid-cols-2">
              {canAssign && (
                <Field label="Assign to" htmlFor="assign" hint="A “Counsellor” column in the file overrides this.">
                  <AssignSelect counsellors={counsellors} meId={meId} />
                </Field>
              )}
              <Field label="Source when the file has none" htmlFor="default_source_id">
                <Select id="default_source_id" name="default_source_id" defaultValue="">
                  <option value="">None</option>
                  {sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </Field>
            </div>
          </Card>
        )}

        {learners && canAssign && (
          <Card>
            <CardTitle className="mb-3">4. Who looks after them?</CardTitle>
            <Field label="Assign to" htmlFor="assign">
              <AssignSelect counsellors={counsellors} meId={meId} />
            </Field>
          </Card>
        )}

        </Fragment>

        {state.error && <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{state.error}</p>}
        <div className={`sticky z-10 flex items-center gap-3 border-t border-border bg-background py-3 ${closeSheet ? "-mx-4 bottom-0 px-4 md:-mx-5 md:px-5" : "bottom-[var(--footer-h)] -mx-3 px-3 md:-mx-5 md:px-5"}`}>
          <Button type="submit" disabled={pending || !ready} aria-busy={pending}>{pending ? "Importing… please wait" : "Import"}</Button>
          {!ready && <span className="text-xs text-muted-foreground">{!hasFile ? "Choose a file to continue." : "Enter the CSV title and code to continue."}</span>}
        </div>
      </form>

      {r && (
        <Card aria-live="polite">
          <CardTitle className="mb-2">Import finished</CardTitle>
          <p className="text-sm">
            {r.rows} row{r.rows === 1 ? "" : "s"} read: <strong>{r.learnersCreated}</strong> new learner{r.learnersCreated === 1 ? "" : "s"}, <strong>{r.learnersUpdated}</strong> existing learner{r.learnersUpdated === 1 ? "" : "s"} updated
            {!learners && <>, <strong>{r.leadsCreated}</strong> lead{r.leadsCreated === 1 ? "" : "s"} created{r.leadsUpdated > 0 && <>, <strong>{r.leadsUpdated}</strong> updated</>}</>}, <strong>{r.failed.length}</strong> skipped.
          </p>
          {r.unknownColumns.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Columns not recognised, so skipped: {r.unknownColumns.join(", ")}.</p>}
          <Failures failed={r.failed} />
          <p className="mt-3 text-sm">
            {closeSheet ? (
              <Button type="button" size="sm" onClick={closeSheet}>Close and see the {learners ? "learners" : "leads"}</Button>
            ) : (
              <Link href={learners ? "/learners" : "/leads"} className="font-semibold text-brand underline">See the {learners ? "learners" : "leads"}</Link>
            )}
          </p>
        </Card>
      )}
      {state.added && (
        <Card aria-live="polite">
          <CardTitle className="mb-2">Import finished</CardTitle>
          <p className="text-sm"><strong>{state.added.created}</strong> {mode === "colleges" ? "college" : "connection"}{state.added.created === 1 ? "" : "s"} added, <strong>{state.added.failed.length}</strong> skipped.</p>
          <Failures failed={state.added.failed} />
          <p className="mt-3 text-sm"><Link href={mode === "colleges" ? "/colleges" : "/connections"} className="font-semibold text-brand underline">See the {mode === "colleges" ? "college list" : "connections"}</Link></p>
        </Card>
      )}
    </div>
  );
}
