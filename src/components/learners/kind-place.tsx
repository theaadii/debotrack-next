"use client";

import { useState } from "react";
import { SelectField, TextField } from "@/components/forms";
import { EXPERIENCE_RANGES, yearLabel } from "@/lib/utils";
import { STUDY_YEARS } from "@/lib/year";
import { listOptions } from "@/lib/education";

const KINDS = [{ value: "student", label: "Student" }, { value: "professional", label: "Working professional" }];
const YEARS = STUDY_YEARS.map((y) => ({ value: y, label: yearLabel(y) }));

export type KindPlaceValues = Partial<Record<"kind" | "college_id" | "branch" | "year" | "qualification" | "company" | "work_designation" | "experience_years", string | number | null>>;

/**
 * Type first, then that type's own fields: a student picks a college from the list and gives degree / course,
 * year and branch; a working professional types a company, work designation (job title) and years of experience.
 * The other type's fields aren't sent, and the server saves them as empty.
 */
export function KindPlace({ d, colleges, degrees, branches }: { d: KindPlaceValues; colleges: { id: number; name: string }[]; degrees: string[]; branches: string[] }) {
  const [k, setK] = useState(d.kind === "professional" ? "professional" : "student");
  return (
    <>
      <SelectField name="kind" label="Type" searchable={false} emptyLabel={null} defaultValue={k} options={KINDS} onChange={(e) => setK(e.target.value)} />
      {k === "student" ? (
        <>
          <SelectField
            name="college_id"
            label="School / College"
            defaultValue={d.college_id}
            emptyLabel="None"
            options={colleges.map((c) => ({ value: c.id, label: c.name }))}
            hint={colleges.length ? undefined : "The college list is empty. Add colleges under Learners → Schools & Colleges."}
          />
          <SelectField name="qualification" label="Degree / Course" options={listOptions(degrees, d.qualification)} defaultValue={d.qualification} />
          <SelectField name="year" label="Year" searchable={false} options={YEARS} defaultValue={d.year} />
          <SelectField name="branch" label="Branch / Stream" options={listOptions(branches, d.branch)} defaultValue={d.branch} />
        </>
      ) : (
        <>
          <TextField name="company" label="Company" defaultValue={d.company} />
          <TextField name="work_designation" label="Work designation" defaultValue={d.work_designation} hint="Their job title, e.g. QA Engineer" />
          <SelectField name="experience_years" label="Years of experience" searchable={false} options={EXPERIENCE_RANGES.map((r) => ({ value: r.value, label: r.label }))} defaultValue={d.experience_years} />
        </>
      )}
    </>
  );
}
