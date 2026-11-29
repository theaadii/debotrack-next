import type { FormState } from "./form-state";
import type { ImportResult } from "@/server/importer";

export type ImportState = FormState & { result?: ImportResult; /** Connections and college-list imports: rows added, and the rows skipped with why. */
  added?: { created: number; failed: { row: number; reason: string }[] } };
