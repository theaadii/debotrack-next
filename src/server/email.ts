import "server-only";

export type Email = { to: string; subject: string; text: string; html?: string };

/** True once Resend is set up. Until then nothing that depends on email changes anything (no password is reset). */
export function emailConfigured(): boolean {
  return !!process.env.EMAIL_API_KEY && !!process.env.EMAIL_FROM;
}

/**
 * Sends one email through Resend. EMAIL_FROM must be on a domain verified in Resend (e.g. "deboTrack <no-reply@deboistech.in>");
 * EMAIL_REPLY_TO is optional. The reason for a failure is for the administrator; the response body is only logged.
 */
export async function sendEmail(msg: Email): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!emailConfigured()) return { ok: false, error: "Email sending isn't set up yet." };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.EMAIL_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM,
        to: [msg.to],
        ...(process.env.EMAIL_REPLY_TO ? { reply_to: process.env.EMAIL_REPLY_TO } : {}),
        subject: msg.subject,
        text: msg.text,
        ...(msg.html ? { html: msg.html } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return { ok: true };
    console.error("[email] Resend refused the message", res.status, await res.text().catch(() => ""));
    return { ok: false, error: res.status === 429 ? "The email service is rate limiting, try again shortly." : "The email service refused the message." };
  } catch (e) {
    console.error("[email] send failed", e);
    return { ok: false, error: "The email service could not be reached." };
  }
}
