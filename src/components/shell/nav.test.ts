import { describe, expect, it } from "vitest";
import { hasPermission, type AccessInfo } from "@/lib/permissions";
import { visibleNav } from "./nav";

const labels = (a: AccessInfo) => visibleNav((k) => hasPermission(a, k)).flatMap((g) => g.items.map((i) => i.label));

describe("sidebar per role", () => {
  it("full access sees everything; Settings only appears with a settings permission", () => {
    expect(labels({ permissionType: "all", permissions: [], level: 2 })).toContain("Settings");
    expect(labels({ permissionType: "custom", permissions: ["leads.view"], level: 3 })).not.toContain("Settings");
    expect(labels({ permissionType: "custom", permissions: ["notice.manage"], level: 3 })).toEqual(["Dashboard", "Settings"]);
  });

  it("follows view permissions and drops empty groups", () => {
    const g = visibleNav((k) => k === "programs.view");
    expect(g.map((x) => x.name)).toEqual(["Admissions", "Catalogue"]);
    expect(g[0]!.items.map((i) => i.label)).toEqual(["Dashboard"]);
    expect(g[1]!.items.map((i) => i.label)).toEqual(["Programs"]);
  });

  it("nobody with no permissions is left with only the dashboard", () => {
    expect(labels({ permissionType: "custom", permissions: [], level: 3 })).toEqual(["Dashboard"]);
  });
});
