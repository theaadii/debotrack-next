"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { attemptLogin, passwordProblem } from "@/lib/auth";
import { supabaseAdmin, supabaseAnon, updateLogin } from "@/lib/supabase";
import { fromEmailLink } from "@/lib/reset-token";

export type LoginState = { error?: string; email?: string };

const schema = z.object({ email: z.string().trim().email("Enter a valid email address."), password: z.string().min(1, "Enter your password.") });

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const parsed = schema.safeParse({ email: form.get("email"), password: form.get("password") });
  const email = String(form.get("email") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your details.", email };

  const result = await attemptLogin(parsed.data.email, parsed.data.password);
  if (!result.ok) return { error: result.error, email };
  redirect("/dashboard");
}

export type ResetState = { error?: string; email?: string; done?: boolean; fieldErrors?: Record<string, string> };

/**
 * This site's address, for links in e-mails. On a deployment it comes from the settings, never from the request, whose
 * headers the sender controls.
 */
async function siteUrl() {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
}

/** Sends the reset e-mail. Always answers the same, so it can't be used to find out who has an account. */
export async function forgotPasswordAction(_prev: ResetState, form: FormData): Promise<ResetState> {
  const parsed = z.string().trim().email().safeParse(form.get("email"));
  if (!parsed.success) return { error: "Enter a valid email address.", email: String(form.get("email") ?? "") };
  const email = parsed.data;

  // The Supabase project may hold other people's logins: only e-mail people who have an active account here.
  const [u] = await db.select({ id: users.id }).from(users).where(and(sql`lower(${users.email}) = ${email.toLowerCase()}`, eq(users.active, true))).limit(1);
  if (u) await supabaseAnon().auth.resetPasswordForEmail(email, { redirectTo: `${await siteUrl()}/reset-password` });
  return { done: true, email };
}

/** The token is the one-time access token from the e-mail link; Supabase tells us whose it is. */
export async function resetPasswordAction(_prev: ResetState, form: FormData): Promise<ResetState> {
  const token = String(form.get("token") ?? "");
  const password = String(form.get("password") ?? "");
  const errors: Record<string, string> = {};
  const problem = passwordProblem(password);
  if (problem) errors.password = problem;
  if (password !== form.get("confirm")) errors.confirm = "The two passwords don't match.";
  if (Object.keys(errors).length) return { fieldErrors: errors, error: "Please fix the highlighted fields." };

  const { data, error } = await supabaseAdmin().auth.getUser(token);
  // Only a token from an e-mailed link may set a password, not one from signing in (whose holder knows the old one).
  if (error || !data.user || !fromEmailLink(token)) return { error: "This reset link is invalid or has expired. Ask for a new one." };
  const [u] = await db.select({ id: users.id, active: users.active }).from(users).where(eq(users.authId, data.user.id)).limit(1);
  if (!u || !u.active) return { error: "This reset link is invalid or has expired. Ask for a new one." };

  const err = await updateLogin(data.user.id, { password });
  if (err) return { error: err };
  await db.delete(sessions).where(eq(sessions.userId, u.id)); // sign out everywhere
  return { done: true };
}
