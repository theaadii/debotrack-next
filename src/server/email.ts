import "server-only";

export type Email = { to: string; subject: string; text: string };

/** Flip to true once the provider's send call below is written. */
const PROVIDER_READY = false;

/** True once email can really be sent. Until then nothing that depends on email changes anything (no password is reset). */
export function emailConfigured(): boolean {
  return PROVIDER_READY && !!process.env.EMAIL_API_KEY && !!process.env.EMAIL_FROM;
}

/**
 * Sends one plain-text email. The provider isn't chosen yet: put its send call below (usually one `fetch` to its HTTP
 * API with the key in a header), set EMAIL_API_KEY and EMAIL_FROM, then set PROVIDER_READY to true.
 */
export async function sendEmail(msg: Email): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!emailConfigured()) return { ok: false, error: "Email sending isn't set up yet." };
  // ponytail: provider call goes here once the API is given, e.g.
  // const res = await fetch("<provider send URL>", { method: "POST", headers: { Authorization: `Bearer ${process.env.EMAIL_API_KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ from: process.env.EMAIL_FROM, to: msg.to, subject: msg.subject, text: msg.text }) });
  // return res.ok ? { ok: true } : { ok: false, error: `The email service answered ${res.status}.` };
  void msg;
  return { ok: false, error: "Email sending isn't set up yet." };
}
