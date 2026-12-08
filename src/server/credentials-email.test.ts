import { describe, expect, it, vi } from "vitest";

const sent: { to: string; text: string; html?: string }[] = [];
vi.mock("./email", () => ({ sendEmail: async (m: (typeof sent)[number]) => (sent.push(m), { ok: true }) }));
vi.mock("@/lib/site-url", () => ({ siteUrl: async () => "https://track.test" }));

import { sendCredentials } from "./credentials-email";

describe("login email", () => {
  it("escapes the name, email and password in the HTML (but not in the plain-text part)", async () => {
    await sendCredentials({ name: `<script>alert(1)</script> Bob`, email: `a"b<c>@x.test`, password: `P&<b>"'9z` }, "created");
    const { html, text } = sent[0]!;
    expect(html).not.toMatch(/<script>|<b>|a"b<c>/);
    expect(html).toContain("Hi &lt;script&gt;alert(1)&lt;/script&gt;,");
    expect(html).toContain("a&quot;b&lt;c&gt;@x.test");
    expect(html).toContain("P&amp;&lt;b&gt;&quot;&#39;9z");
    expect(text).toContain(`P&<b>"'9z`);
  });
  it("tells a reset from a new account", async () => {
    await sendCredentials({ name: "Asha Rao", email: "asha@x.test", password: "Pw-1234567a" }, "reset");
    expect(sent.at(-1)!.html).toContain("Hi Asha,");
    expect(sent.at(-1)!.html).toContain("set a new password");
  });
});
