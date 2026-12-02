import { touchSession } from "@/lib/auth";

/** Called while the person is clicking or typing, so an active session doesn't time out. */
export async function POST() {
  return new Response(null, { status: (await touchSession()) ? 204 : 401 });
}
