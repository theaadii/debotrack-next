import { Blank } from "@/components/ui/blank";
import { CopyButton } from "@/components/copy-button";
import { experienceLabel, yearLabel } from "@/lib/utils";

/** One "label: value" line of a details card; an empty value shows N/A. */
export function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children || <Blank />}</dd>
    </div>
  );
}

/** The CSV a learner was imported from: its code (the title on hover), or "No CSV" for one added by hand. */
export function CsvCell({ code, title }: { code: string | null; title: string | null }) {
  return code ? <span className="whitespace-nowrap font-semibold tabular-nums" title={title ?? undefined}>{code}</span> : <span className="whitespace-nowrap text-xs text-muted-foreground">No CSV</span>;
}

type L = {
  phones: string[]; emails: string[]; kind: "student" | "professional"; college: string | null; city: string | null;
  branch: string | null; year: number | null; qualification: string | null; workDesignation: string | null; experienceYears: number | null;
};

/** A learner's contact and study / work details: a student's college, degree, year and branch, or a professional's company, designation and experience. */
export function LearnerRows({ l }: { l: L }) {
  const pro = l.kind === "professional";
  return (
    <>
      <DetailRow label="Phone">{l.phones.length > 0 && l.phones.map((p) => <span key={p} className="mr-3 inline-flex items-center gap-1"><a href={`tel:${p}`} className="text-brand hover:underline">{p}</a><CopyButton value={p} what="phone number" /></span>)}</DetailRow>
      <DetailRow label="Email">{l.emails.length > 0 && l.emails.map((e) => <span key={e} className="mr-3 inline-flex items-center gap-1"><a href={`mailto:${e}`} className="break-all text-brand hover:underline">{e}</a><CopyButton value={e} what="email" /></span>)}</DetailRow>
      <DetailRow label="Type">{pro ? "Working professional" : "Student"}</DetailRow>
      {pro ? (
        <>
          <DetailRow label="Company">{l.college}</DetailRow>
          <DetailRow label="Work designation">{l.workDesignation}</DetailRow>
          <DetailRow label="Experience">{experienceLabel(l.experienceYears)}</DetailRow>
        </>
      ) : (
        <>
          <DetailRow label="College">{l.college}</DetailRow>
          <DetailRow label="Degree / Course">{l.qualification}</DetailRow>
          <DetailRow label="Year">{l.year ? yearLabel(l.year) : null}</DetailRow>
          <DetailRow label="Branch">{l.branch}</DetailRow>
        </>
      )}
      <DetailRow label="City">{l.city}</DetailRow>
    </>
  );
}
