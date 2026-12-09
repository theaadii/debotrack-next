import "server-only";
import { headers } from "next/headers";

/**
 * This site's address, for links in e-mails. On a deployment it comes from the settings, never from the request, whose
 * headers the sender controls.
 */
export async function siteUrl() {
  // Only the origin: an APP_URL set to a page ("https://site/login") would otherwise make every link ".../login/login".
  if (process.env.APP_URL) {
    try { return new URL(process.env.APP_URL).origin; } catch { /* not a URL: fall through to the deployment's own address */ }
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
}
