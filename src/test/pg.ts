import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import * as schema from "@/db/schema";

/**
 * A throwaway Postgres in memory with the tables from schema.ts, for tests that need real SQL. Use it in place of the
 * app's connection: vi.mock("@/db", async () => ({ db: await (await import("@/test/pg")).testDb() }))
 */
export async function testDb() {
  const client = new PGlite();
  for (const statement of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await client.exec(statement);
  return drizzle(client, { schema });
}
