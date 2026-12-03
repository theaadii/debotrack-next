import { expect, it } from "vitest";
import { echo } from "./form-state";

it("keeps what was typed, but never a password", () => {
  const form = new FormData();
  for (const name of ["email", "current", "password", "confirm", "$ACTION_ID"]) form.set(name, "x");
  expect(echo(form)).toEqual({ email: "x" });
});
