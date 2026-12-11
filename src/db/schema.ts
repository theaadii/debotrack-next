import {
  pgSchema,
  integer,
  text,
  boolean,
  timestamp,
  numeric,
  jsonb,
  date,
  smallint,
  uuid,
  index,
  primaryKey,
  uniqueIndex,
  check,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { PROGRAM_STATUSES } from "../lib/program-status";

/** Everything lives in its own "app" schema, so it can share a PostgreSQL database with other software. */
export const app = pgSchema("app");

const id = () => integer("id").primaryKey().generatedAlwaysAsIdentity();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

// ---------------------------------------------------------------- access
export const roles = app.table("roles", {
  id: id(),
  name: text("name").notNull().unique(),
  description: text("description"),
  /** "all" = administrator (every permission); "custom" = only the listed permission keys. */
  permissionType: text("permission_type", { enum: ["all", "custom"] }).notNull().default("custom"),
  permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
  /** "own" = the user only sees learners / enquiries assigned to them. */
  viewScope: text("view_scope", { enum: ["all", "own"] }).notNull().default("all"),
  /** Rank in the hierarchy: 1 = Super Admin (exactly one user), then Administrator 2, Counsellor 3, and any later rows. A user can only manage people at their own level or below. */
  level: smallint("level").notNull().default(3),
  createdAt: createdAt(),
}).enableRLS();

export const users = app.table(
  "users",
  {
    id: id(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    /** The Supabase Auth login (auth.users.id) that holds this person's password. Null only until `db:seed` links it. */
    authId: uuid("auth_id").unique(),
    roleId: integer("role_id").notNull().references(() => roles.id),
    active: boolean("active").notNull().default(true),
    /** Set when an administrator chose or generated the password: the person must pick their own before using the app. */
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_key").on(sql`lower(${t.email})`), index("users_role_idx").on(t.roleId)],
).enableRLS();

export const sessions = app.table(
  "sessions",
  {
    /** SHA-256 of the cookie token — a stolen database cannot be replayed as a session. */
    id: text("id").primaryKey(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)],
).enableRLS();

export const loginAttempts = app.table(
  "login_attempts",
  {
    id: id(),
    key: text("key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("login_attempts_key_idx").on(t.key, t.createdAt)],
).enableRLS();

// ---------------------------------------------------------------- reference data
/** The fixed set of pipeline statuses. Changed only by a database migration, never from the app. */
export const stageName = app.enum("stage_name", ["New", "In Progress", "Won", "Lost"]);
export const stageKind = app.enum("stage_kind", ["open", "won", "lost"]);
/** Where a program stands: active ones (and their open batches) are offered to new leads; completed and inactive ones are not. */
export const programStatus = app.enum("program_status", PROGRAM_STATUSES);

export const pipelineStages = app.table("pipeline_stages", {
  id: id(),
  name: stageName("name").notNull().unique(),
  kind: stageKind("kind").notNull().default("open"),
  sortOrder: integer("sort_order").notNull().default(0),
  probability: smallint("probability").notNull().default(0),
}).enableRLS();

export const leadSources = app.table("lead_sources", { id: id(), name: text("name").notNull().unique(), sortOrder: integer("sort_order").notNull().default(0) }).enableRLS();
/** What a counsellor can log on a lead (Note, Call…); editable in Settings. `hasDate`: it is planned for a date and time. */
export const activityTypes = app.table("activity_types", {
  id: id(),
  name: text("name").notNull().unique(),
  hasDate: boolean("has_date").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
}).enableRLS();
/** The titles a counsellor picks from when planning a follow-up (Call back, Fee discussion…); edited in Settings. A follow-up keeps the title as text. */
/** `forNote` / `forTask`: which of the two forms offers the title. */
export const followUpTitles = app.table("follow_up_titles", { id: id(), name: text("name").notNull(), sortOrder: integer("sort_order").notNull().default(0), forNote: boolean("for_note").notNull().default(true), forTask: boolean("for_task").notNull().default(true) }, (t) => [uniqueIndex("follow_up_titles_name_key").on(sql`lower(${t.name})`)]).enableRLS();

export const programs = app.table("programs", {
  id: id(),
  name: text("name").notNull().unique(),
  description: text("description"),
  status: programStatus("status").notNull().default("active"),
  createdAt: createdAt(),
}).enableRLS();

export const batches = app.table(
  "batches",
  {
    id: id(),
    programId: integer("program_id").notNull().references(() => programs.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    startDate: date("start_date"),
    fee: numeric("fee", { precision: 12, scale: 2 }).notNull().default("0"),
    seats: integer("seats"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    index("batches_program_idx").on(t.programId),
    uniqueIndex("batches_program_name_key").on(t.programId, sql`lower(${t.name})`),
    check("batches_amounts_check", sql`${t.fee} >= 0 and ${t.seats} >= 0`),
  ],
).enableRLS();

// ---------------------------------------------------------------- people
/** Schools and colleges: the fixed list students pick from (working professionals type a company instead). */
export const colleges = app.table(
  "colleges",
  {
    id: id(),
    name: text("name").notNull(),
    city: text("city"),
    /** Unused by the app. Still in the database; drop it (a hand-run migration) once the code that stops using it is live. */
    website: text("website"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("colleges_name_key").on(sql`lower(${t.name})`)],
).enableRLS();

/** The Degree / Course and Branch / Stream choices for students, edited under Settings. Learners keep the text itself. */
export const degrees = app.table("degrees", { id: id(), name: text("name").notNull(), sortOrder: integer("sort_order").notNull().default(0) }, (t) => [uniqueIndex("degrees_name_key").on(sql`lower(${t.name})`)]).enableRLS();
/** Which degrees a college offers: a college has many degrees and a degree many colleges. Edited under Settings and on the college's page. */
export const collegeDegrees = app.table(
  "college_degrees",
  {
    collegeId: integer("college_id").notNull().references(() => colleges.id, { onDelete: "cascade" }),
    degreeId: integer("degree_id").notNull().references(() => degrees.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.collegeId, t.degreeId] }), index("college_degrees_degree_idx").on(t.degreeId)],
).enableRLS();
export const branches = app.table("branches", { id: id(), name: text("name").notNull(), sortOrder: integer("sort_order").notNull().default(0) }, (t) => [uniqueIndex("branches_name_key").on(sql`lower(${t.name})`)]).enableRLS();

/** A connection's role at an institution (HOD, Principal, TPO…), edited under Settings. `hasBranch`: the role belongs to one branch (HOD, Faculty). */
export const designations = app.table(
  "designations",
  { id: id(), name: text("name").notNull(), hasBranch: boolean("has_branch").notNull().default(false), sortOrder: integer("sort_order").notNull().default(0) },
  (t) => [uniqueIndex("designations_name_key").on(sql`lower(${t.name})`)],
).enableRLS();

/** Students and working professionals (what the old CRM called "persons"). */
export const learners = app.table(
  "learners",
  {
    id: id(),
    name: text("name").notNull(),
    phones: jsonb("phones").$type<string[]>().notNull().default([]),
    emails: jsonb("emails").$type<string[]>().notNull().default([]),
    /** Last 10 digits of every phone / lower-cased emails: used to recognise an existing learner. */
    phoneKeys: text("phone_keys").array().notNull().default(sql`'{}'::text[]`),
    emailKeys: text("email_keys").array().notNull().default(sql`'{}'::text[]`),
    /** Students only: a college from the list. */
    collegeId: integer("college_id").references(() => colleges.id, { onDelete: "set null" }),
    /** Working professionals only: where they work, as typed, their job title and years of experience. */
    company: text("company"),
    workDesignation: text("work_designation"),
    /** Legacy: the job title before work_designation; no longer written. Dropped by a later migration. */
    designation: text("designation"),
    experienceYears: smallint("experience_years"),
    /** Students only: branch / stream, year of study and degree / course. */
    branch: text("branch"),
    year: smallint("year"),
    /** The calendar year whose June roll-over already looked at this student (moved up, or kept as is). Null: never. */
    yearRolledIn: smallint("year_rolled_in"),
    qualification: text("qualification"),
    city: text("city"),
    /** The CSV import that created this learner (its title, and the unique code typed for it). Both null: added by hand. */
    csvTitle: text("csv_title"),
    csvCode: text("csv_code"),
    kind: text("kind", { enum: ["student", "professional"] }).notNull().default("student"),
    ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("learners_college_idx").on(t.collegeId),
    index("learners_owner_idx").on(t.ownerId),
    index("learners_csv_code_idx").on(sql`lower(${t.csvCode})`),
    index("learners_phone_keys_idx").using("gin", t.phoneKeys),
    index("learners_email_keys_idx").using("gin", t.emailKeys),
    index("learners_name_idx").on(sql`lower(${t.name})`),
    // A student's fields and a working professional's fields never mix.
    check(
      "learners_place_by_kind",
      sql`(${t.kind} = 'student' and ${t.company} is null and ${t.designation} is null and ${t.workDesignation} is null and ${t.experienceYears} is null) or (${t.kind} = 'professional' and ${t.collegeId} is null and ${t.branch} is null and ${t.year} is null and ${t.qualification} is null)`,
    ),
  ],
).enableRLS();

/** Contacts we have made at institutions: HOD, Principal, TPO… (the old "Contact Book"). */
export const connections = app.table(
  "connections",
  {
    id: id(),
    name: text("name").notNull(),
    designation: text("designation"),
    /** Set only when the designation has a branch (HOD, Faculty…). */
    branch: text("branch"),
    phone: text("phone"),
    email: text("email"),
    collegeId: integer("college_id").references(() => colleges.id, { onDelete: "set null" }),
    notes: text("notes"),
    ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("connections_college_idx").on(t.collegeId), index("connections_owner_idx").on(t.ownerId)],
).enableRLS();

// ---------------------------------------------------------------- enquiries
export const leads = app.table(
  "leads",
  {
    id: id(),
    learnerId: integer("learner_id").notNull().references(() => learners.id, { onDelete: "cascade" }),
    stageId: integer("stage_id").notNull().references(() => pipelineStages.id),
    sourceId: integer("source_id").references(() => leadSources.id, { onDelete: "set null" }),
    programId: integer("program_id").references(() => programs.id, { onDelete: "set null" }),
    batchId: integer("batch_id").references(() => batches.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    /** Course fee: shown for reference, taken from the batch; never edited by hand. */
    courseFee: numeric("course_fee", { precision: 12, scale: 2 }),
    discountType: text("discount_type", { enum: ["percent", "fixed"] }),
    discountValue: numeric("discount_value", { precision: 12, scale: 2 }),
    /** Course fee less the discount — what the learner actually pays. */
    finalFee: numeric("final_fee", { precision: 12, scale: 2 }),
    expectedCloseDate: date("expected_close_date"),
    ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
    remarks: text("remarks"),
    /** Who referred the learner, when the source is "Referral". */
    referredBy: text("referred_by"),
    lostReason: text("lost_reason"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("leads_learner_idx").on(t.learnerId),
    index("leads_stage_idx").on(t.stageId),
    index("leads_owner_idx").on(t.ownerId),
    index("leads_created_idx").on(t.createdAt),
    index("leads_source_idx").on(t.sourceId),
    index("leads_program_idx").on(t.programId),
    index("leads_batch_idx").on(t.batchId),
    check("leads_amounts_check", sql`${t.courseFee} >= 0 and ${t.finalFee} >= 0 and ${t.discountValue} >= 0 and (${t.discountType} <> 'percent' or ${t.discountValue} <= 100)`),
  ],
).enableRLS();

export const activities = app.table(
  "activities",
  {
    id: id(),
    leadId: integer("lead_id").references(() => leads.id, { onDelete: "cascade" }),
    learnerId: integer("learner_id").references(() => learners.id, { onDelete: "cascade" }),
    userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
    /** "system": written by the app (status changed, imported…); "user": logged by a person, of kind `typeId`. */
    type: text("type", { enum: ["user", "system"] }).notNull(),
    typeId: integer("type_id").references(() => activityTypes.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    comment: text("comment"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    done: boolean("done").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    index("activities_lead_idx").on(t.leadId),
    index("activities_starts_idx").on(t.startsAt),
    index("activities_learner_idx").on(t.learnerId),
    index("activities_user_idx").on(t.userId),
    index("activities_type_idx").on(t.typeId),
  ],
).enableRLS();

// ---------------------------------------------------------------- quotes
export type QuoteAddress = { address?: string; city?: string; state?: string; postcode?: string; country?: string };

/** A priced offer to a learner, with line items, tax and a PDF (the same idea as Laravel's quotes). */
export const quotes = app.table(
  "quotes",
  {
    id: id(),
    subject: text("subject").notNull(),
    description: text("description"),
    /** Set when the quote is for a learner; otherwise the recipient is the free-text name below. */
    learnerId: integer("learner_id").references(() => learners.id, { onDelete: "cascade" }),
    recipientKind: text("recipient_kind", { enum: ["learner", "college", "vendor", "other"] }).notNull().default("learner"),
    /** Who the quote is for when it is not a learner: a college, a vendor, another organisation. */
    recipientName: text("recipient_name"),
    recipientContact: text("recipient_contact"),
    leadId: integer("lead_id").references(() => leads.id, { onDelete: "set null" }),
    /** The sales person. */
    ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
    billingAddress: jsonb("billing_address").$type<QuoteAddress>(),
    subTotal: numeric("sub_total", { precision: 12, scale: 2 }).notNull().default("0"),
    discountAmount: numeric("discount_amount", { precision: 12, scale: 2 }).notNull().default("0"),
    taxAmount: numeric("tax_amount", { precision: 12, scale: 2 }).notNull().default("0"),
    adjustmentAmount: numeric("adjustment_amount", { precision: 12, scale: 2 }).notNull().default("0"),
    grandTotal: numeric("grand_total", { precision: 12, scale: 2 }).notNull().default("0"),
    expiredAt: date("expired_at"),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("quotes_learner_idx").on(t.learnerId),
    index("quotes_lead_idx").on(t.leadId),
    index("quotes_owner_idx").on(t.ownerId),
    index("quotes_created_idx").on(t.createdAt),
    check("quotes_total_check", sql`${t.grandTotal} >= 0`),
  ],
).enableRLS();

export const quoteItems = app.table(
  "quote_items",
  {
    id: id(),
    quoteId: integer("quote_id").notNull().references(() => quotes.id, { onDelete: "cascade" }),
    position: smallint("position").notNull().default(0),
    sku: text("sku"),
    name: text("name").notNull(),
    quantity: integer("quantity").notNull().default(1),
    price: numeric("price", { precision: 12, scale: 2 }).notNull().default("0"),
    discountKind: text("discount_kind", { enum: ["percent", "amount"] }).notNull().default("percent"),
    discountValue: numeric("discount_value", { precision: 12, scale: 2 }).notNull().default("0"),
    discountAmount: numeric("discount_amount", { precision: 12, scale: 2 }).notNull().default("0"),
    taxPercent: numeric("tax_percent", { precision: 6, scale: 2 }).notNull().default("0"),
    taxAmount: numeric("tax_amount", { precision: 12, scale: 2 }).notNull().default("0"),
    total: numeric("total", { precision: 12, scale: 2 }).notNull().default("0"),
  },
  (t) => [
    index("quote_items_quote_idx").on(t.quoteId),
    check("quote_items_amounts_check", sql`${t.quantity} >= 1 and ${t.price} >= 0 and ${t.discountValue} >= 0 and ${t.taxPercent} between 0 and 100`),
  ],
).enableRLS();

// ---------------------------------------------------------------- misc
/** At most one row (id = 1): a planned shutdown of the server that counsellors are warned about. */
export const serverNotice = app.table("server_notice", {
  id: integer("id").primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull(),
  message: text("message"),
}).enableRLS();

export const settings = app.table("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
}).enableRLS();
