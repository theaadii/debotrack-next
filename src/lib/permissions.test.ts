import { describe, expect, it } from "vitest";
import { canBeCounsellor, hasPermission, rankProblem, SUPER_LEVEL, type AccessInfo } from "./permissions";

describe("permissions", () => {
  it("only levels 2 and 3 can be a counsellor", () => {
    expect([1, 2, 3, 4, 99].map(canBeCounsellor)).toEqual([false, true, true, false, false]);
  });

  const superAdmin: AccessInfo = { permissionType: "all", permissions: [], level: SUPER_LEVEL };
  const admin: AccessInfo = { permissionType: "all", permissions: [], level: 2 };
  const custom: AccessInfo = { permissionType: "custom", permissions: ["leads.view", "settings.roles", "settings.users"], level: 3 };

  it("lets only the Super Admin change roles and permissions", () => {
    expect(hasPermission(superAdmin, "settings.roles")).toBe(true);
    expect(hasPermission(admin, "settings.roles")).toBe(false);
    expect(hasPermission(custom, "settings.roles")).toBe(false); // even if a role has it stored
  });

  it("keeps deleting notes and follow-ups to the Super Admin, until it is ticked for someone else", () => {
    expect(hasPermission(superAdmin, "activities.delete")).toBe(true);
    expect(hasPermission(admin, "activities.delete")).toBe(false); // full access does not include it
    expect(hasPermission({ ...admin, permissions: ["activities.delete"] }, "activities.delete")).toBe(true);
    expect(hasPermission({ ...custom, permissions: ["activities.delete"] }, "activities.delete")).toBe(true);
    expect(hasPermission(custom, "activities.delete")).toBe(false);
  });

  it("lets you manage only people at your level or below, and keeps the Super Admin one person", () => {
    expect(rankProblem(2, 3, 3, 0)).toBeNull(); // an Administrator edits a Counsellor
    expect(rankProblem(2, undefined, 2, 0)).toBeNull(); // ...or adds another Administrator
    expect(rankProblem(2, SUPER_LEVEL, SUPER_LEVEL, 0)).not.toBeNull(); // ...but can't touch the Super Admin
    expect(rankProblem(2, 3, SUPER_LEVEL, 0)).not.toBeNull(); // ...or promote anyone to it
    expect(rankProblem(SUPER_LEVEL, 3, SUPER_LEVEL, 1)).not.toBeNull(); // a second Super Admin
    expect(rankProblem(SUPER_LEVEL, SUPER_LEVEL, SUPER_LEVEL, 0)).toBeNull(); // the Super Admin editing themself
    expect(rankProblem(SUPER_LEVEL, SUPER_LEVEL, 2, 0)).not.toBeNull(); // ...can't step down and leave the role empty
  });

  it("keeps managing users with full-access roles, and everything else as ticked", () => {
    expect(hasPermission(admin, "settings.users")).toBe(true);
    expect(hasPermission(custom, "settings.users")).toBe(false);
    expect(hasPermission(admin, "leads.edit")).toBe(true);
    expect(hasPermission(custom, "leads.view")).toBe(true);
    expect(hasPermission(custom, "leads.edit")).toBe(false);
  });
});
