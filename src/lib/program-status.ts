/** Where a program stands. Active programs (and their open batches) are offered to new leads; the others are not. */
export const PROGRAM_STATUSES = ["active", "completed", "inactive"] as const;
export type ProgramStatus = (typeof PROGRAM_STATUSES)[number];

export const PROGRAM_STATUS_LABEL: Record<ProgramStatus, string> = { active: "Active", completed: "Completed", inactive: "Inactive" };

export const isProgramStatus = (v: unknown): v is ProgramStatus => PROGRAM_STATUSES.includes(v as ProgramStatus);

/** A batch follows its program: open while the program is active, closed once it is completed or inactive. (Used by the Programs page; options.ts and dashboard.ts apply the same rule in their queries.) */
export const batchIsOpen = (program: ProgramStatus) => program === "active";
