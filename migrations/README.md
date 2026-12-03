# Hand-run migrations

`pnpm db:push` keeps `src/db/schema.ts` and the database in step, but it can't convert existing data or drop things safely.
Changes that do, and anything else run by hand, are kept here as plain SQL files named by date, in the order they were run against the shared database. Each is safe to re-run.

Rules:
- Additive changes (new columns, new tables) can run before the code that uses them is deployed.
- Drops and renames run only after the code that stops using them is live. Running a drop first is what broke production on 2026-11-29.
