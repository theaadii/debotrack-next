# Hand-run migrations

`pnpm db:push` keeps `src/db/schema.ts` and the database in step, but it can't convert existing data or drop things safely.
Changes that do are kept in one plain SQL file, in the order they were run against the shared database. It is safe to re-run.

Rules:
- Additive changes (new columns, new tables) can run before the code that uses them is deployed.
- Drops and renames run only after the code that stops using them is live. Running a drop first is what broke production on 2026-11-29.
