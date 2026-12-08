import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { buildCollegesExport, fileResponse } from "@/server/exporter";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!session.can("learners.manage")) return NextResponse.json({ error: "You don't have permission to export colleges." }, { status: 403 });
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 80) || undefined;
  return fileResponse(await buildCollegesExport(session, q), "csv", "colleges");
}
