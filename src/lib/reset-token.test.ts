import { describe, expect, it } from "vitest";
import { fromEmailLink } from "./reset-token";

const token = (claims: unknown) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

describe("fromEmailLink", () => {
  it("accepts a link's token and nothing else", () => {
    expect(fromEmailLink(token({ amr: [{ method: "otp" }] }))).toBe(true);
    expect(fromEmailLink(token({ amr: [{ method: "recovery" }] }))).toBe(true);
    expect(fromEmailLink(token({ amr: [{ method: "password" }] }))).toBe(false);
    expect(fromEmailLink(token({ amr: [{ method: "otp" }, { method: "password" }] }))).toBe(false);
    expect(fromEmailLink(token({}))).toBe(false);
    expect(fromEmailLink("not a token")).toBe(false);
  });
});
