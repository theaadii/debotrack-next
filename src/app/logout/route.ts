import { NextResponse, type NextRequest } from "next/server";
import { destroySession } from "@/lib/auth";

/**
 * Signing out is a plain form post, so the browser loads the sign-in page from scratch: the app keeps left pages alive,
 * and on a shared computer the next person must not find the previous one's screens or half-typed forms behind Back.
 */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin) {
    // "Origin: null" (sandboxed or cross-origin redirects) isn't a URL.
    try {
      if (new URL(origin).host !== request.headers.get("host")) return new NextResponse(null, { status: 403 });
    } catch {
      return new NextResponse(null, { status: 403 });
    }
  }
  await destroySession();
  return NextResponse.redirect(new URL("/login", request.url), 303);
}
