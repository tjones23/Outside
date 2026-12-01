import { connection, type NextRequest } from "next/server";
import { conditionsSite } from "@/lib/resort-conditions";
import { getResortConditions } from "@/lib/sources/cached";
import { badRequest, respond } from "@/lib/sources/respond";

/**
 * A resort's own snow report and lift and trail status: `?id=<resort id>`.
 * Only resorts in `CONDITIONS_SITES` have one; the id picks from that list,
 * so a request can never send the server somewhere else.
 */
export async function GET(request: NextRequest) {
  await connection();
  const site = conditionsSite(request.nextUrl.searchParams.get("id") ?? "");
  if (!site) return badRequest("No conditions report for that resort.");
  return respond(`${site.name}'s conditions`, await getResortConditions(site), (data) => data, request);
}
