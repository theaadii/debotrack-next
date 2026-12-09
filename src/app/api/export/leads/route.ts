import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { buildLeadsExport, fileResponse } from "@/server/exporter";
import { leadFiltersFrom } from "@/server/leads";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!session.can("leads.export")) return NextResponse.json({ error: "You don't have permission to export leads." }, { status: 403 });

  const p = req.nextUrl.searchParams;
  const built = await buildLeadsExport(session, leadFiltersFrom(Object.fromEntries(p)));
  return fileResponse(built, p.get("format") === "csv" ? "csv" : "xlsx", "leads");
}
