"use client";

import { useState } from "react";
import { AreaField, FormGrid, SelectField, TextField } from "@/components/forms";
import { listOptions } from "@/lib/education";

type Role = { name: string; hasBranch: boolean };

export function ConnectionFields({
  colleges,
  designations,
  branches,
  d,
}: {
  colleges: { id: number; name: string }[];
  /** Settings → Degrees, branches & designations. */
  designations: Role[];
  branches: string[];
  d?: { name?: string; designation?: string | null; branch?: string | null; phone?: string | null; email?: string | null; collegeId?: number | null; notes?: string | null };
}) {
  const [role, setRole] = useState(d?.designation ?? "");
  // HOD, Faculty… belong to a branch: then the Branch dropdown shows.
  const hasBranch = designations.some((r) => r.hasBranch && r.name === role);
  return (
    <FormGrid>
      <TextField name="name" label="Name" required defaultValue={d?.name} className="md:col-span-2" />
      <SelectField
        name="designation"
        label="Designation"
        defaultValue={d?.designation}
        emptyLabel="None"
        options={listOptions(designations.map((r) => r.name), d?.designation)}
        onChange={(e) => setRole(e.target.value)}
        hint={designations.length ? undefined : "The list is empty. Add designations under Settings → Degrees, branches & designations."}
      />
      <SelectField name="college_id" label="School / College" defaultValue={d?.collegeId} emptyLabel="None" options={colleges.map((c) => ({ value: c.id, label: c.name }))} />
      {hasBranch && <SelectField name="branch" label="Branch / Stream" defaultValue={d?.branch} emptyLabel="None" options={listOptions(branches, d?.branch)} />}
      <TextField name="phone" label="Phone" type="tel" inputMode="tel" defaultValue={d?.phone} />
      <TextField name="email" label="Email" type="email" defaultValue={d?.email} />
      <AreaField name="notes" label="Notes" defaultValue={d?.notes} className="md:col-span-2" />
    </FormGrid>
  );
}
