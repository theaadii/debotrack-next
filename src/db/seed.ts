/**
 * Creates the starting data: roles, the first administrator, pipeline stages, lead sources and activity types.
 * Safe to run again: a list that already has anything in it is left alone, so entries deleted in Settings stay deleted.
 * Run:  pnpm db:seed
 * Reads .env.local / .env when present, so it also works with DATABASE_URL exported in the shell.
 */
import { randomBytes } from "node:crypto";
import { DEFAULT_BRANCHES, DEFAULT_DEGREES } from "../lib/education";
import { ADMIN_LEVEL, COUNSELLOR_LEVEL, SUPER_LEVEL } from "../lib/permissions";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { and, count, eq, isNull } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { pgConnection } from "./connection";
import * as s from "./schema";

// Same lookup as drizzle.config.ts. dotenv ignores missing files.
config({ path: ".env.local" });
config();

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const pool = new Pool({ ...pgConnection(url), max: 1 });
const db = drizzle(pool, { schema: s });

const COUNSELLOR_PERMISSIONS = [
  "leads.view", "leads.create", "leads.edit", "leads.import", "leads.export",
  "learners.view", "learners.manage", "programs.view", "connections.view", "activities.manage",
  "quotes.view", "quotes.create", "quotes.edit",
];

const isEmpty = async (table: PgTable) => (await db.select({ n: count() }).from(table))[0]!.n === 0;

async function main() {
  if (await isEmpty(s.roles)) {
    await db.insert(s.roles).values([
      { name: "Super Admin", description: "Full access, and the only one who can change roles and permissions", permissionType: "all", permissions: [], viewScope: "all", level: SUPER_LEVEL },
      { name: "Administrator", description: "Full access", permissionType: "all", permissions: [], viewScope: "all", level: ADMIN_LEVEL },
      { name: "Counsellor", description: "Works the leads assigned to them", permissionType: "custom", permissions: COUNSELLOR_PERMISSIONS, viewScope: "own", level: COUNSELLOR_LEVEL },
    ]);
  }

  // One row per value of the stage_name enum (a fixed set); already-present statuses are left as they are.
  await db.insert(s.pipelineStages).values([
    { name: "New", kind: "open", sortOrder: 1, probability: 0 },
    { name: "In Progress", kind: "open", sortOrder: 2, probability: 25 },
    { name: "Won", kind: "won", sortOrder: 5, probability: 100 },
    { name: "Lost", kind: "lost", sortOrder: 6, probability: 0 },
  ]).onConflictDoNothing();

  if (await isEmpty(s.leadSources)) await db.insert(s.leadSources).values(["College visit", "Direct", "Email", "Phone", "Referral", "Walk-in", "Web", "Web Form"].map((name, i) => ({ name, sortOrder: i + 1 })));
  if (await isEmpty(s.degrees)) await db.insert(s.degrees).values(DEFAULT_DEGREES.map((name) => ({ name })));
  if (await isEmpty(s.branches)) await db.insert(s.branches).values(DEFAULT_BRANCHES.map((name) => ({ name })));
  if (await isEmpty(s.activityTypes)) await db.insert(s.activityTypes).values([{ name: "Note" }, { name: "Task", hasDate: true }].map((t, i) => ({ ...t, sortOrder: i + 1 })));

  // [title, offered on notes, offered on tasks]
  const titles: [string, boolean, boolean][] = [
    ["Call - connected", true, false], ["Call - no answer", true, false], ["Call back", false, true],
    ["WhatsApp / email sent", true, false], ["Send details", false, true], ["Counselling session", true, true],
    ["Demo / campus visit", true, true], ["Fee discussion", true, true], ["Documents follow-up", true, true],
    ["Payment update", true, false], ["Payment reminder", false, true], ["Enrolment follow-up", false, true], ["General note", true, false],
  ];
  if (await isEmpty(s.followUpTitles)) await db.insert(s.followUpTitles).values(titles.map(([name, forNote, forTask], i) => ({ name, forNote, forTask, sortOrder: i + 1 })));

  await db.insert(s.settings).values({ key: "footer_message", value: "Ready to turn today's leads into admissions?" }).onConflictDoNothing();

  if (await isEmpty(s.users)) {
    const [admin] = await db.select().from(s.roles).where(eq(s.roles.level, SUPER_LEVEL)).limit(1);
    if (!admin) throw new Error("There is no Super Admin role to give the first administrator.");
    await db.insert(s.users).values({ name: "Administrator", email: process.env.SEED_ADMIN_EMAIL || "admin@example.com", roleId: admin.id });
  }

  // Passwords live in Supabase Auth: give each active user without a login one (also links admins created before the move).
  const unlinked = await db.select().from(s.users).where(and(isNull(s.users.authId), eq(s.users.active, true)));
  if (unlinked.length) {
    const sbUrl = process.env.SUPABASE_URL, sbKey = process.env.SUPABASE_SECRET_KEY;
    if (!sbUrl || !sbKey) throw new Error("SUPABASE_URL and SUPABASE_SECRET_KEY must be set to create logins.");
    const sb = createClient(sbUrl, sbKey, { auth: { persistSession: false, autoRefreshToken: false } });
    for (const u of unlinked) {
      const generated = !process.env.SEED_ADMIN_PASSWORD;
      const password = process.env.SEED_ADMIN_PASSWORD || `Dt-${randomBytes(9).toString("base64url")}!9`;
      const { data, error } = await sb.auth.admin.createUser({ email: u.email, password, email_confirm: true });
      if (error || !data.user) throw new Error(`Could not create the login for ${u.email}: ${error?.message} (if it says the email exists, the Supabase project already has that email — use another SEED_ADMIN_EMAIL).`);
      await db.update(s.users).set({ authId: data.user.id }).where(eq(s.users.id, u.id));
      console.log(`
Login created:
  email:    ${u.email}
  password: ${generated ? password : "(the one you set in SEED_ADMIN_PASSWORD)"}
  Change it after signing in.
`);
    }
  } else {
    console.log("Every active user already has a login.");
  }
  console.log("Seed finished.");
}

main().then(() => pool.end()).catch(async (e) => { console.error(e); await pool.end(); process.exit(1); });
