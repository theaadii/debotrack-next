# deboTrack (Next.js)

Deboistech's admissions CRM: a full-stack TypeScript app. It keeps all its tables in its own `app` schema of a PostgreSQL database.

| | |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack, **Cache Components + Partial Prefetching**), React 19 |
| Language / UI | TypeScript, Tailwind CSS 4, Manrope, lucide icons, Recharts, Sonner toasts, next-themes (dark mode) |
| Data | PostgreSQL via Drizzle ORM (`pg` / node-postgres), all tables in their own `app` schema |
| Auth | Supabase Auth holds the passwords; the app's own sessions (random token, only its SHA-256 stored, HTTP-only cookie), roles and sign-in lockout |
| Files | CSV and Excel import / export (`papaparse`, `exceljs`) |
| Quality | strict TypeScript, ESLint (React Compiler rules), Vitest (unit tests, plus database tests on an in-memory Postgres), run by GitHub Actions on pull requests |

## Run it

```bash
pnpm install
cp .env.example .env.local        # database URLs and the SUPABASE_* keys
pnpm db:push                      # creates the "app" schema and tables
pnpm db:seed                      # roles, pipeline stages, sources, first administrator (password printed once)
pnpm dev -H 127.0.0.1             # http://127.0.0.1:3000
```

Production runs on **Vercel** (check a build the way Vercel does it with `VERCEL=1 pnpm build`). Set the same variables as
`.env.local` there, using the pooled `DATABASE_URL`, plus `DATABASE_CA_CERT` so the database's certificate is verified.

Database changes that `db:push` can't do safely, and any run by hand, are in `migrations/` (see its README).

Other commands: `pnpm test`, `pnpm typecheck`, `pnpm lint`.

> This is a recent Next.js: `middleware` is now `proxy`, `cookies()` / `params` / `searchParams` are async, and uncached data
> must sit under `<Suspense>` (the `(app)/loading.tsx` file provides it). The version's own docs are in
> `node_modules/next/dist/docs/` and `AGENTS.md` tells coding agents to read them first.

## What is in it

Everything the daily work needs, with the same behaviour and wording as the Laravel version:

- **Enquiries**: list (search, filters, pagination) and **board** view, inline status dropdown (one fixed compact size), create / edit / view / delete.
  Student card + lead details, pipeline bar, notes and planned calls / meetings / tasks with a timeline. If someone else saved
  the same record while you had its edit form open, your save is refused with a message instead of overwriting theirs.
- **Fees**: the course fee comes from the chosen **batch** and cannot be typed. The counsellor gives a **percent or rupee discount** (up to 100%), or types the **final fee** and the discount follows;
  final fees are whole rupees, worked out again on the server. A saved lead keeps its course fee until a different batch is picked. The fee, discount and final fee are exported too.
- **Learners** and **Schools & Colleges** as two tabs of one sidebar entry; a learner's profile lists their enquiries and has "Create enquiry".
  When a form is saved with a phone or email another learner already has (phones match on the last 10 digits), it asks **merge or keep separate**; nothing is saved until you choose. A spreadsheet import links to the existing learner. The learner page lists all their leads as history, including other counsellors' (those aren't links for a counsellor who can't open them).
- **Quotes**: line items with discount and tax, bill to a learner, college, vendor or anyone else, PDF download.
- **Import / export** of enquiries, learners and connections (CSV or Excel): downloadable templates, columns matched by title in any order,
  **"Same for every row"** College / Branch / Year, "learners only" mode, round-robin assignment, a per-row report of what failed and why.
  Importing the same file again adds nothing twice: a learner who already has a lead for that program and batch is skipped.
  Exports defuse spreadsheet formulas (`=`, `@`, `+cmd…`) so a malicious name cannot run in Excel. Exporting learners or
  connections needs the right to manage them.
- **Programs & batches**, **Connections** (HOD / Principal / TPO contacts grouped by institution), **Activities** (today / overdue / upcoming / done).
- **Dashboard**: key numbers, pipeline funnel, enquiries-per-day chart, follow-ups today, latest enquiries, by source, by program, upcoming batches, counsellors.
- **Users, roles and permissions**: custom roles with per-feature permissions and a "sees only their own" scope; lead sources, activity types, degrees and branches editable in Settings (pipeline statuses are fixed). Managing users and roles needs an administrator (a role with full access).
- **Server shutdown notice**: an administrator announces a shutdown; every open page shows a popup with download buttons for a read-only copy of that person's data.
- Footer greeting and **clock**, dark mode, phone / tablet layout with a menu drawer, keyboard-friendly forms, accessible labels and live regions.

## Security notes

- Passwords live in Supabase Auth (bcrypt); sessions are random 256-bit tokens, stored hashed, signed out after 3 h without activity (30 days at most), revoked on sign-out, on deactivation and on password change.
- Sign-in lockout: 5 wrong tries per email+IP (and 20 per IP) lock that pair for 15 minutes; a wrong email takes as long as a wrong password.
- Every page and action re-checks the session **and** the permission on the server; `proxy.ts` is only a first redirect.
  "Only their own" roles are filtered inside every query, and records they may not see answer 404. They reach a learner
  they look after or one of whose leads is theirs; deleting a learner stays with the learner's own counsellor.
- Server Actions carry Next.js's built-in origin checks; all SQL is parameterised (Drizzle); security headers are set in `next.config.ts`.
- A Content-Security-Policy blocks external scripts, frames and form targets. It still allows inline scripts, because a nonce-based policy would make every page dynamic.
- Inputs are checked on the server: phone (7 to 15 digits), email format, length limits, dates, seats, discounts. Ids in URLs that don't fit the database answer 404.
- Not done yet: two-factor sign-in, an audit log screen.

## Not ported yet (the Laravel app has them)

Custom-field builder (Settings → Attributes), workflows, webhooks, web forms, email templates / mail inbox, tags and groups,
data migration from the old Laravel database (the EAV tables need a mapping script), per-feature on/off switchboard, Magic AI, Google Contacts.
The modules the Laravel build already switched **off** for admissions work (warehouses, campaigns, products, data transfer) are intentionally absent.

## Layout

```
src/db/            schema.ts (all tables), index.ts (connection), connection.ts (TLS), seed.ts
src/lib/           auth, permissions, fee maths, phone / year parsing, spreadsheet column map (+ unit tests)
src/server/        everything that reads for a page (leads, learners, programs, settings, dashboard …) and the shared
                   writes: lead-service.ts (every lead change and its history), learner-service.ts, importer.ts
src/app/(app)/     the signed-in pages, each with its server actions
src/app/api/       export, template, notice and learner look-up endpoints
src/components/    UI kit (ui/), forms kit, shell (sidebar, footer, popup), feature components
src/test/          the in-memory Postgres used by tests
migrations/        SQL run by hand against the database
```
