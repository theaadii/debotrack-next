import { AreaField, FormGrid, SelectField, TextField, DateField } from "@/components/forms";
import { PROGRAM_STATUSES, PROGRAM_STATUS_LABEL, type ProgramStatus } from "@/lib/program-status";

export function ProgramFields({ d }: { d?: { name?: string; description?: string | null; status?: ProgramStatus } }) {
  return (
    <FormGrid>
      <TextField name="name" label="Program name" required defaultValue={d?.name} className="md:col-span-2" />
      <AreaField name="description" label="Description" defaultValue={d?.description} className="md:col-span-2" />
      <SelectField name="status" label="Status" emptyLabel={null} searchable={false} defaultValue={d?.status ?? "active"} options={PROGRAM_STATUSES.map((s) => ({ value: s, label: PROGRAM_STATUS_LABEL[s] }))} hint="Only active programs, and all their batches, are offered to new leads. Completed and inactive programs close their batches." />
    </FormGrid>
  );
}

export function BatchFields({
  programs,
  d,
}: {
  programs: { id: number; name: string }[];
  d?: { program_id?: string; name?: string; start_date?: string | null; fee?: string; seats?: string };
}) {
  return (
    <FormGrid>
      <SelectField name="program_id" label="Program" required emptyLabel="Choose…" defaultValue={d?.program_id} options={programs.map((p) => ({ value: p.id, label: p.name }))} />
      <TextField name="name" label="Batch name" required defaultValue={d?.name} placeholder="e.g. Jan 2027 weekday" />
      <DateField name="start_date" label="Start date" defaultValue={d?.start_date} />
      <TextField name="fee" label="Course fee (₹)" type="number" min="0" step="any" inputMode="decimal" required defaultValue={d?.fee} hint="Shown on leads for this batch; counsellors can only add a discount." />
      <TextField name="seats" label="Seats" type="number" min="0" defaultValue={d?.seats} />
    </FormGrid>
  );
}
