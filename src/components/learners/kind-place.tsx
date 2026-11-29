"use client";

import { useState } from "react";
import { SelectField, TextField } from "@/components/forms";

const KINDS = [{ value: "student", label: "Student" }, { value: "professional", label: "Working professional" }];

/** Type first; then a student picks a college from the list, a working professional types a company. */
export function KindPlace({
  kind,
  collegeId,
  company,
  colleges,
}: {
  kind?: string;
  collegeId?: string | number | null;
  company?: string | null;
  colleges: { id: number; name: string }[];
}) {
  const [k, setK] = useState(kind === "professional" ? "professional" : "student");
  return (
    <>
      <SelectField name="kind" label="Type" emptyLabel={null} defaultValue={k} options={KINDS} onChange={(e) => setK(e.target.value)} />
      {k === "student" ? (
        <SelectField
          name="college_id"
          label="School / College"
          defaultValue={collegeId}
          emptyLabel="None"
          options={colleges.map((c) => ({ value: c.id, label: c.name }))}
          hint={colleges.length ? undefined : "The college list is empty. Add colleges under Learners → Schools & Colleges."}
        />
      ) : (
        <TextField name="company" label="Company" defaultValue={company} />
      )}
    </>
  );
}
