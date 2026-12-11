import "server-only";
import { siteUrl } from "@/lib/site-url";
import { sendEmail } from "./email";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const label = "margin:0 0 4px;font:700 11px Arial,sans-serif;letter-spacing:1.4px;text-transform:uppercase;color:#7d8f84";
const value = "margin:0 0 20px;font:16px Consolas,Menlo,monospace;color:#111;word-break:break-all";

/** The email that gives someone their sign-in: on account creation, and when an administrator sets a new password. */
export async function sendCredentials(u: { name: string; email: string; password: string }, kind: "created" | "reset") {
  const site = await siteUrl();
  const loginUrl = `${site}/login`;
  const first = u.name.trim().split(/\s+/)[0] || "there";
  const intro = kind === "created" ? "Your deboTrack account is ready." : "An administrator has set a new password for your deboTrack account. Your old password no longer works.";
  const first_time = "This password is temporary: when you sign in you will be asked to choose your own, and that is the one to use from then on.";
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your deboTrack login</title></head>
<body style="margin:0;background:#f2f4f3;font-family:Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f4f3"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#fff;border-top:6px solid #135f2e">
<tr><td align="center" style="padding:28px 30px 8px"><img src="${esc(site)}/brand/logo-light.png" alt="deboTrack" width="140" style="display:block;height:auto"></td></tr>
<tr><td style="padding:16px 40px 4px"><h1 style="margin:0;font:700 24px Arial,sans-serif;color:#111">Hi ${esc(first)},</h1>
<p style="margin:10px 0 0;font:15px/24px Arial,sans-serif;color:#4a4a4a">${intro} Sign in with the details below. ${first_time}</p></td></tr>
<tr><td style="padding:20px 40px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EAF4EC;border-radius:12px"><tr><td style="padding:22px 24px 2px">
<p style="${label}">Sign in at</p><p style="${value}"><a href="${esc(loginUrl)}" style="color:#15602F;text-decoration:none">${esc(loginUrl)}</a></p>
<p style="${label}">Email</p><p style="${value}">${esc(u.email)}</p>
<p style="${label}">Password</p><p style="${value}">${esc(u.password)}</p>
</td></tr></table></td></tr>
<tr><td align="center" style="padding:0 40px 8px"><a href="${esc(loginUrl)}" style="display:inline-block;padding:13px 32px;background:#409B51;color:#fff;font:700 14px Arial,sans-serif;text-decoration:none;border-radius:6px">Sign in</a></td></tr>
<tr><td style="padding:16px 40px 32px;font:13px/20px Arial,sans-serif;color:#7d8f84">Keep these details private. You can change your password any time with &ldquo;Forgot password&rdquo; on the sign-in page.<br><br>Warm regards,<br><strong style="color:#008037">Team deboistech</strong></td></tr>
</table></td></tr></table></body></html>`;
  const text = `Hi ${first},\n\n${intro} ${first_time}\n\nSign in at: ${loginUrl}\nEmail: ${u.email}\nPassword: ${u.password}\n\nKeep these details private. You can change your password any time with "Forgot password" on the sign-in page.\n\nTeam deboistech\n`;
  return sendEmail({ to: u.email, subject: kind === "created" ? "Your deboTrack account" : "Your deboTrack password was reset", text, html });
}
