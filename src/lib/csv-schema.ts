/** The columns of the enquiry spreadsheet — one definition shared by the template, the importer and the exporter. */
export type ColKey =
  | "lead_id" | "referred_by" | "kind" | "work_designation" | "experience" | "name" | "phone" | "email" | "college" | "branch" | "year" | "title" | "source" | "stage" | "counsellor"
  | "course_fee" | "expected_close_date" | "program" | "batch" | "city" | "qualification" | "discount_type" | "discount_value"
  | "final_fee" | "remarks" | "lost_reason" | "created_at" | "closed_at";

export type Column = { key: ColKey; label: string; aliases: string[]; importable: boolean };

export const COLUMNS: Column[] = [
  { key: "lead_id", label: "Lead ID", aliases: ["leadid", "enquiryid"], importable: true },
  { key: "name", label: "Learner Name", aliases: ["learnername", "studentname", "name", "fullname", "student", "candidatename", "candidate", "nameofstudent", "nameofthestudent", "nameofcandidate"], importable: true },
  { key: "phone", label: "Phone", aliases: ["phone", "mobile", "mobileno", "mobilenumber", "phonenumber", "phoneno", "contactnumber", "contactno", "contact", "contactnumbers", "whatsapp", "whatsappnumber", "whatsappno", "studentmobile", "studentphone", "studentmobileno", "studentcontact"], importable: true },
  { key: "email", label: "Email", aliases: ["email", "emails", "emailid", "emailaddress", "mail", "studentemail", "studentemailid"], importable: true },
  { key: "college", label: "School / College / Company", aliases: ["schoolcollegecompany", "school", "college", "institute", "institution", "schoolcollege", "collegename", "schoolname", "institutename"], importable: true },
  { key: "branch", label: "Branch / Stream", aliases: ["branch", "stream", "branchstream", "department", "dept"], importable: true },
  { key: "year", label: "Year of Study", aliases: ["year", "yearofstudy", "academicyear", "studyyear"], importable: true },
  { key: "title", label: "Lead Title", aliases: ["enquirytitle", "inquirytitle", "title", "leadtitle"], importable: true },
  { key: "source", label: "Source", aliases: ["source", "leadsource"], importable: true },
  // Not "category" (reservation category in Indian sheets) or "profile" (usually a LinkedIn link).
  { key: "kind", label: "Type", aliases: ["type", "learnertype", "studentorprofessional", "studentprofessional"], importable: true },
  { key: "work_designation", label: "Work Designation", aliases: ["workdesignation", "designation", "jobtitle", "role", "position", "currentrole"], importable: true },
  { key: "experience", label: "Years of Experience", aliases: ["experience", "yearsofexperience", "workexperience", "totalexperience", "exp", "yoe"], importable: true },
  { key: "referred_by", label: "Referred By", aliases: ["referredby", "referrer", "referredbyname"], importable: true },
  { key: "stage", label: "Stage", aliases: ["stage", "leadstage", "pipelinestage", "status"], importable: true },
  { key: "counsellor", label: "Counsellor", aliases: ["counsellor", "counselor", "salesowner", "assignedto", "owner"], importable: true },
  { key: "course_fee", label: "Course Fee", aliases: ["coursefee", "fee", "fees", "leadvalue", "amount"], importable: true },
  { key: "expected_close_date", label: "Expected Enrolment Date", aliases: ["expectedenrolmentdate", "expectedenrollmentdate", "expectedclosedate", "enrolmentdate", "enrollmentdate"], importable: true },
  { key: "program", label: "Program", aliases: ["program", "programme", "course", "courseinterested"], importable: true },
  { key: "batch", label: "Batch", aliases: ["batch"], importable: true },
  { key: "city", label: "City", aliases: ["city", "town", "location"], importable: true },
  { key: "qualification", label: "Degree / Course", aliases: ["degreecourse", "degree", "qualification", "education"], importable: true },
  { key: "discount_type", label: "Discount Type", aliases: ["discounttype"], importable: true },
  { key: "discount_value", label: "Discount", aliases: ["discount", "discountvalue", "discountamount"], importable: true },
  { key: "final_fee", label: "Final Fee", aliases: ["finalfee", "decidedfee"], importable: false },
  { key: "remarks", label: "Remarks", aliases: ["notes", "note", "description", "remarks", "remark", "comment", "comments"], importable: true },
  { key: "lost_reason", label: "Lost Reason", aliases: ["lostreason"], importable: false },
  { key: "created_at", label: "Created At", aliases: ["createdat", "createddate", "enquirydate"], importable: false },
  { key: "closed_at", label: "Closed At", aliases: ["closedat"], importable: false },
];

/** Columns offered in the template: the importable ones except the Lead ID. */
export const TEMPLATE_KEYS: ColKey[] = ["name", "phone", "email", "kind", "college", "qualification", "branch", "year", "work_designation", "experience", "city", "source", "referred_by", "program", "batch", "counsellor", "expected_close_date", "remarks"];
export const LEARNER_TEMPLATE_KEYS: ColKey[] = ["name", "phone", "email", "kind", "college", "qualification", "branch", "year", "work_designation", "experience", "city"];

export const normalizeHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** For a row of header cells, which column each one is (or null when we don't recognise it). */
export function mapHeaders(headers: string[]): (ColKey | null)[] {
  const taken = new Set<ColKey>();
  const out: (ColKey | null)[] = headers.map(() => null);
  // Exact column titles first, so a looser alias ("Contact") never takes the place of the real column ("Phone").
  for (const match of [(c: Column, n: string) => normalizeHeader(c.label) === n, (c: Column, n: string) => c.aliases.includes(n)]) {
    headers.forEach((h, i) => {
      if (out[i]) return;
      const col = COLUMNS.find((c) => c.importable && !taken.has(c.key) && match(c, normalizeHeader(h)));
      if (col) {
        taken.add(col.key);
        out[i] = col.key;
      }
    });
  }
  return out;
}

/** Spreadsheet programs run text starting with = + - @ as a formula. Defuse such cells in exports. */
export function safeCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  // A leading + or - is only left alone when the rest is a plain number or phone list.
  return /^[=@\t\r]|^[+-](?![\d\s().,+-]*$)/.test(s) ? `'${s}` : s;
}

/** The reverse, for files we exported ourselves. */
export function unsafeCell(s: string): string {
  return /^'[=@+-]/.test(s) ? s.slice(1) : s;
}
